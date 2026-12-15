import { deflate, inflate } from './compress.ts';
import type { Channels } from './peer.ts';

export const PROTOCOL_VERSION = 1;
/** A live gesture, including one bucket fill. */
export const MAX_CELLS = 512;
/** Same cap the local save uses for stored edits. */
export const MAX_EDITS = 300_000;
const PART_SIZE = 150;
const PACK_LIMIT = 8_000_000;
const HELLO_MS = 1000;

export type EditOp = 'place' | 'break' | 'paint';

export interface CellChange {
  x: number;
  y: number;
  z: number;
  id: number;
  op: EditOp;
}

export interface StoredEdit {
  x: number;
  y: number;
  z: number;
  id: number;
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  moving: boolean;
}

export interface SharedWorld {
  seed: number;
  mode: 'adventure' | 'oneblock';
  creative: boolean;
  edits: StoredEdit[];
  pose: Pose;
}

/**
 * Host half of a room. The guest's hello gets a snapshot of the world.
 * Later block edits and poses are forwarded. The host browser decides what is stored.
 */
export class HostSession {
  onGuestEdits: (cells: CellChange[]) => void = () => {};
  onGuestPose: (pose: Pose) => void = () => {};
  onHello: () => void = () => {};
  private seated = false;
  private welcoming = false;
  private poseSeq = 0;
  private seenPose = 0;
  private readonly detach: Array<() => void> = [];

  constructor(
    private readonly channels: Channels,
    private readonly snapshot: () => SharedWorld,
  ) {
    this.detach.push(channels.reliable.onMessage((data) => void this.receive(data, 'reliable')));
    this.detach.push(channels.views.onMessage((data) => void this.receive(data, 'views')));
  }

  close(): void {
    for (const stop of this.detach) stop();
    this.detach.length = 0;
  }

  /** Edits the host already applied, for the guest to apply. */
  broadcast(cells: CellChange[]): void {
    const safe = cells.filter(isCell).slice(0, MAX_CELLS);
    if (safe.length === 0 || !this.seated) return;
    void send(this.channels.reliable, { t: 'edit', v: PROTOCOL_VERSION, cells: safe });
  }

  sendPose(pose: Pose): void {
    if (!this.seated || !isPose(pose)) return;
    this.poseSeq += 1;
    this.channels.views.send(JSON.stringify({ t: 'pose', v: PROTOCOL_VERSION, seq: this.poseSeq, pose }));
  }

  private async receive(data: string | Uint8Array, from: 'reliable' | 'views'): Promise<void> {
    const message = await unpack(data);
    if (!message) return;
    if (message.t === 'hello' && from === 'reliable') {
      if (this.seated || this.welcoming) return;
      this.welcoming = true;
      this.seated = true;
      await this.sendWelcome();
      this.onHello();
      return;
    }
    if (message.t === 'edit' && from === 'reliable' && this.seated) {
      const cells = readCells(message.cells);
      if (cells.length === 0) return;
      this.onGuestEdits(cells);
      return;
    }
    if (message.t === 'pose' && isPose(message.pose) && typeof message.seq === 'number' && message.seq >= this.seenPose) {
      this.seenPose = message.seq;
      this.onGuestPose(message.pose);
    }
  }

  private async sendWelcome(): Promise<void> {
    const world = this.snapshot();
    const edits = world.edits.filter(isStored).slice(0, MAX_EDITS);
    const parts = Math.ceil(edits.length / PART_SIZE);
    await send(this.channels.reliable, {
      t: 'welcome',
      v: PROTOCOL_VERSION,
      seed: world.seed,
      mode: world.mode,
      creative: world.creative,
      pose: world.pose,
      parts,
    });
    for (let index = 0; index < parts; index++) {
      await send(this.channels.reliable, {
        t: 'part',
        v: PROTOCOL_VERSION,
        index,
        edits: edits.slice(index * PART_SIZE, (index + 1) * PART_SIZE),
      });
    }
  }
}

/**
 * Guest half. It repeats hello until the host snapshot arrives, then accepts
 * live edits. Edits that arrive early are held until `openEdits`.
 */
export class GuestSession {
  onEdits: (cells: CellChange[]) => void = () => {};
  onPose: (pose: Pose) => void = () => {};
  private poseSeq = 0;
  private seenPose = 0;
  private seated = false;
  private editsOpen = false;
  private readonly held: CellChange[][] = [];
  private expectedParts = 0;
  private header: SharedWorld | null = null;
  private readonly parts: StoredEdit[][] = [];
  private helloTimer: ReturnType<typeof setInterval> | null = null;
  private welcomeTimer: ReturnType<typeof setTimeout> | null = null;
  private resolveWelcome: ((world: SharedWorld) => void) | null = null;
  private rejectWelcome: ((error: Error) => void) | null = null;
  private readonly welcomePromise: Promise<SharedWorld>;

  constructor(
    private readonly channels: Channels,
    welcomeMs = 15_000,
  ) {
    this.welcomePromise = new Promise((resolve, reject) => {
      this.resolveWelcome = resolve;
      this.rejectWelcome = reject;
      this.welcomeTimer = setTimeout(() => this.failWelcome(new Error('timeout')), welcomeMs);
    });
    channels.reliable.onMessage((data) => void this.receive(data));
    channels.views.onMessage((data) => void this.receive(data));
    this.hello();
    this.helloTimer = setInterval(() => this.hello(), HELLO_MS);
  }

  welcome(): Promise<SharedWorld> {
    return this.welcomePromise;
  }

  /** Live edits wait until the snapshot has been applied. */
  openEdits(): void {
    this.editsOpen = true;
    for (const cells of this.held.splice(0)) this.onEdits(cells);
  }

  sendEdits(cells: CellChange[]): void {
    const safe = cells.filter(isCell).slice(0, MAX_CELLS);
    if (safe.length === 0 || !this.seated) return;
    void send(this.channels.reliable, { t: 'edit', v: PROTOCOL_VERSION, cells: safe });
  }

  sendPose(pose: Pose): void {
    if (!this.seated || !isPose(pose)) return;
    this.poseSeq += 1;
    this.channels.views.send(JSON.stringify({ t: 'pose', v: PROTOCOL_VERSION, seq: this.poseSeq, pose }));
  }

  close(): void {
    this.stopHello();
    if (this.welcomeTimer) clearTimeout(this.welcomeTimer);
    this.welcomeTimer = null;
    this.failWelcome(new Error('closed'));
  }

  private hello(): void {
    if (this.seated) return;
    this.channels.reliable.send(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION }));
  }

  private stopHello(): void {
    if (this.helloTimer) clearInterval(this.helloTimer);
    this.helloTimer = null;
  }

  private failWelcome(error: Error): void {
    this.rejectWelcome?.(error);
    this.resolveWelcome = null;
    this.rejectWelcome = null;
  }

  private async receive(data: string | Uint8Array): Promise<void> {
    const message = await unpack(data);
    if (!message) return;
    if (message.t === 'welcome' && isPose(message.pose) && isMode(message.mode) && isSeed(message.seed) && isPartCount(message.parts)) {
      if (this.header) return;
      this.seated = true;
      this.stopHello();
      this.expectedParts = message.parts;
      this.header = {
        seed: message.seed,
        mode: message.mode,
        creative: message.creative === true,
        edits: [],
        pose: message.pose,
      };
      this.maybeFinish();
      return;
    }
    if (message.t === 'part' && typeof message.index === 'number' && Array.isArray(message.edits)) {
      if (this.header && !this.resolveWelcome) return;
      this.parts[message.index] = message.edits.filter(isStored);
      this.maybeFinish();
      return;
    }
    if (message.t === 'edit') {
      const cells = readCells(message.cells);
      if (cells.length === 0) return;
      if (this.editsOpen) this.onEdits(cells);
      else this.held.push(cells);
      return;
    }
    if (message.t === 'pose' && isPose(message.pose) && typeof message.seq === 'number' && message.seq >= this.seenPose) {
      this.seenPose = message.seq;
      this.onPose(message.pose);
    }
  }

  private maybeFinish(): void {
    if (!this.header || !this.resolveWelcome) return;
    if (this.parts.filter((part) => part !== undefined).length < this.expectedParts) return;
    const edits: StoredEdit[] = [];
    for (let index = 0; index < this.expectedParts; index++) edits.push(...(this.parts[index] ?? []));
    if (this.welcomeTimer) clearTimeout(this.welcomeTimer);
    this.welcomeTimer = null;
    const resolve = this.resolveWelcome;
    this.resolveWelcome = null;
    this.rejectWelcome = null;
    resolve({ ...this.header, edits });
  }
}

async function send(channel: Channels['reliable'], message: unknown): Promise<void> {
  const text = JSON.stringify(message);
  if (text.length < 9_000) {
    channel.send(text);
    return;
  }
  channel.send(await deflate(text));
}

async function unpack(data: string | Uint8Array): Promise<Record<string, unknown> | null> {
  try {
    const text = typeof data === 'string' ? data : await inflate(data, PACK_LIMIT);
    if (!text) return null;
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed !== 'object' || parsed === null) return null;
    const message = parsed as Record<string, unknown>;
    if (message.v !== PROTOCOL_VERSION || typeof message.t !== 'string') return null;
    return message;
  } catch {
    return null;
  }
}

function readCells(value: unknown): CellChange[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isCell).slice(0, MAX_CELLS);
}

function isCell(value: unknown): value is CellChange {
  if (!isRecord(value)) return false;
  return isStored(value) && (value.op === 'place' || value.op === 'break' || value.op === 'paint')
    && (value.op !== 'break' || value.id === 0);
}

function isStored(value: unknown): value is StoredEdit {
  if (!isRecord(value)) return false;
  return coord(value.x) && coord(value.y) && coord(value.z)
    && value.y >= 0 && value.y < 128
    && typeof value.id === 'number' && Number.isInteger(value.id) && value.id >= 0 && value.id < 256;
}

function isPose(value: unknown): value is Pose {
  if (!isRecord(value)) return false;
  return [value.x, value.y, value.z, value.yaw, value.pitch].every((n) => typeof n === 'number' && Number.isFinite(n))
    && typeof value.moving === 'boolean';
}

function isMode(value: unknown): value is SharedWorld['mode'] {
  return value === 'adventure' || value === 'oneblock';
}

function isSeed(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isPartCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 4_000;
}

function coord(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= 1_000_000;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
