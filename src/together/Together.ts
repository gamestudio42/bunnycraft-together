import type { Broker } from '../net/broker.ts';
import {
  announceRoomFull,
  fanOut,
  GuestSession,
  HostSession,
  hostMatch,
  joinMatch,
  matchLink,
  mqttBroker,
  newSecret,
  PUBLIC_BROKERS,
  REPUBLISH_MS,
  rtcPeer,
  type CellChange,
  type Channels,
  type EditOp,
  type Peer,
  type Pose,
  type SharedWorld,
} from '../net/index.ts';

export type { CellChange, EditOp, Pose, SharedWorld };

export type TogetherFailure = 'timeout' | 'connection_failed' | 'unsupported' | 'room_full';

export class TogetherError extends Error {
  constructor(readonly reason: TogetherFailure) {
    super(reason);
    this.name = 'TogetherError';
  }
}

export interface TogetherHooks {
  snapshot(): SharedWorld;
  applyWorld(world: SharedWorld): void;
  applyCells(cells: CellChange[]): void;
  showPose(pose: Pose): void;
  hidePeer(): void;
  onStatus(text: string): void;
}

interface WorldEdit {
  x: number;
  y: number;
  z: number;
  id: number;
}

/** WebRTC required, and deflate for the world snapshot. */
export function onlineSupported(): boolean {
  return typeof RTCPeerConnection !== 'undefined' && typeof CompressionStream !== 'undefined';
}

/**
 * One room, two players. The host browser is the authority.
 * MQTT only carries the sealed handshake. There is no TURN relay.
 */
export class Together {
  role: 'solo' | 'host' | 'guest' = 'solo';
  link = '';
  /** While true, world edits are queued for the other player. */
  capture = false;
  /** Place or paint. Air is always a break. */
  op: EditOp = 'place';

  private secret: Uint8Array | null = null;
  private broker: Broker | null = null;
  private peer: Peer | null = null;
  private hostSession: HostSession | null = null;
  private guestSession: GuestSession | null = null;
  private fullTimer: ReturnType<typeof setInterval> | null = null;
  private closed = false;
  /** Bumped on close, host, and join so an older handshake loop cannot keep running. */
  private generation = 0;
  private poseAt = 0;
  private readonly pending: CellChange[] = [];

  constructor(private readonly hooks: TogetherHooks) {}

  /** Queue one local edit when a peer is already in the room. */
  note(edit: WorldEdit): void {
    if (!this.capture || this.role === 'solo') return;
    if (this.role === 'host' && !this.hostSession) return;
    if (this.role === 'guest' && !this.guestSession) return;
    const op: EditOp = edit.id === 0 ? 'break' : this.op;
    this.pending.push({ x: edit.x, y: edit.y, z: edit.z, id: edit.id, op });
    if (this.pending.length >= 512) this.flush();
  }

  flush(): void {
    if (this.pending.length === 0) return;
    const ready = this.role === 'host' ? this.hostSession : this.role === 'guest' ? this.guestSession : null;
    if (!ready) return;
    const cells = this.pending.splice(0, 512);
    if (this.role === 'host') this.hostSession?.broadcast(cells);
    else this.guestSession?.sendEdits(cells);
    if (this.pending.length > 0) this.flush();
  }

  sendPose(pose: Pose): void {
    if (this.role === 'solo') return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.poseAt < 100) return;
    this.poseAt = now;
    this.hostSession?.sendPose(pose);
    this.guestSession?.sendPose(pose);
  }

  /** Start waiting for one friend. Returns the link to share. */
  startHosting(): string {
    if (!onlineSupported()) throw new TogetherError('unsupported');
    if (this.role === 'host' && this.link) return this.link;
    if (this.role === 'guest') throw new TogetherError('connection_failed');
    const generation = this.bump();
    this.closed = false;
    this.secret = newSecret();
    this.link = matchLink(location.href, this.secret);
    this.role = 'host';
    this.broker = fanOut(PUBLIC_BROKERS.map((url) => mqttBroker(url)));
    void this.hostLoop(generation);
    return this.link;
  }

  /** Open a `#join=` link. Applies the host world before resolving. */
  async join(secret: Uint8Array): Promise<void> {
    if (!onlineSupported()) throw new TogetherError('unsupported');
    const generation = this.bump();
    this.reset();
    this.closed = false;
    this.role = 'guest';
    this.secret = secret;
    const broker = fanOut(PUBLIC_BROKERS.map((url) => mqttBroker(url)));
    this.broker = broker;
    const peer = rtcPeer();
    this.peer = peer;
    let channels: Channels;
    try {
      channels = await joinMatch({ secret, broker, peer });
    } catch (error) {
      if (this.generation === generation) this.reset();
      else peer.close();
      throw asTogetherError(error);
    } finally {
      broker.close();
      if (this.broker === broker) this.broker = null;
    }
    if (this.closed || this.generation !== generation) {
      peer.close();
      return;
    }
    const session = new GuestSession(channels);
    this.guestSession = session;
    let world: SharedWorld;
    try {
      world = await session.welcome();
    } catch (error) {
      if (this.generation === generation) this.reset();
      else peer.close();
      throw asTogetherError(error);
    }
    if (this.closed || this.generation !== generation) return;
    this.hooks.applyWorld(world);
    session.openEdits();
    session.onEdits = (cells) => this.hooks.applyCells(cells);
    session.onPose = (pose) => this.hooks.showPose(pose);
    channels.reliable.onClose(() => {
      if (this.role !== 'guest') return;
      this.hooks.hidePeer();
      this.hooks.onStatus('A sala fechou.');
      this.role = 'solo';
    });
  }

  close(): void {
    this.bump();
    this.closed = true;
    this.reset();
  }

  private bump(): number {
    this.generation += 1;
    return this.generation;
  }

  private async hostLoop(generation: number): Promise<void> {
    while (!this.closed && this.generation === generation && this.secret && this.broker) {
      const peer = rtcPeer();
      this.peer = peer;
      try {
        const channels = await hostMatch({ secret: this.secret, broker: this.broker, peer });
        if (this.closed || this.generation !== generation) {
          peer.close();
          return;
        }
        this.attachHost(channels);
        await closedChannels(channels);
      } catch (error) {
        peer.close();
        if (this.closed || this.generation !== generation) return;
        const reason = error instanceof Error ? error.message : '';
        this.hooks.onStatus(reason === 'timeout'
          ? 'Ainda esperando. O link continua o mesmo.'
          : 'A conexão falhou. Tentando de novo…');
        if (reason !== 'timeout') await wait(1000);
        continue;
      }
      this.clearFull();
      this.hostSession?.close();
      this.hostSession = null;
      this.hooks.hidePeer();
      if (!this.closed && this.generation === generation) this.hooks.onStatus('O amigo saiu. O link continua valendo.');
    }
  }

  private attachHost(channels: Channels): void {
    this.markFull();
    const session = new HostSession(channels, () => this.hooks.snapshot());
    this.hostSession = session;
    session.onGuestEdits = (cells) => this.hooks.applyCells(cells);
    session.onGuestPose = (pose) => this.hooks.showPose(pose);
    session.onHello = () => this.hooks.onStatus('O amigo entrou. Dá para construir juntos.');
  }

  private markFull(): void {
    this.clearFull();
    const publish = () => {
      if (!this.secret || !this.broker || this.closed) return;
      void announceRoomFull(this.secret, this.broker);
    };
    publish();
    this.fullTimer = setInterval(publish, REPUBLISH_MS);
  }

  private clearFull(): void {
    if (this.fullTimer) clearInterval(this.fullTimer);
    this.fullTimer = null;
  }

  private reset(): void {
    this.clearFull();
    this.capture = false;
    this.pending.length = 0;
    this.hostSession?.close();
    this.guestSession?.close();
    this.hostSession = null;
    this.guestSession = null;
    this.peer?.close();
    this.peer = null;
    this.broker?.close();
    this.broker = null;
    this.secret = null;
    this.link = '';
    this.role = 'solo';
  }
}

function asTogetherError(error: unknown): TogetherError {
  if (error instanceof TogetherError) return error;
  const message = error instanceof Error ? error.message : '';
  if (message === 'room_full') return new TogetherError('room_full');
  if (message === 'timeout') return new TogetherError('timeout');
  if (message === 'unsupported') return new TogetherError('unsupported');
  return new TogetherError('connection_failed');
}

function closedChannels(channels: Channels): Promise<void> {
  return new Promise((resolve) => channels.reliable.onClose(resolve));
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
