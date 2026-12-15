/** One pipe between the host and the guest. */
export interface Channel {
  send(data: string | Uint8Array): void;
  onMessage(handler: (data: string | Uint8Array) => void): () => void;
  onClose(handler: () => void): void;
  close(): void;
}

export type IceKind = 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown';

/** The candidate pair carrying the room. `relay` would be TURN. This build has none. */
export interface IceEnds {
  local: IceKind;
  remote: IceKind;
}

/**
 * `reliable` keeps block edits in order. `views` carries poses: a lost pose is
 * replaced by the next one, so it is not resent.
 */
export interface Channels {
  reliable: Channel;
  views: Channel;
  ice(): Promise<IceEnds | null>;
  drops(): number;
}

/**
 * The host offers, the guest answers, the host accepts.
 * `open` settles when both channels can carry data.
 */
export interface Peer {
  offer(): Promise<string>;
  answer(offer: string): Promise<string>;
  accept(answer: string): Promise<void>;
  readonly open: Promise<Channels>;
  close(): void;
}

/** Public STUN only. There is no TURN relay. */
export const STUN_SERVERS: readonly string[] = ['stun:stun.l.google.com:19302'];

const GATHER_MS = 3000;

/** Browser WebRTC. The offer or answer is sent once ICE gathering finishes. */
export function rtcPeer(stun: readonly string[] = STUN_SERVERS): Peer {
  const connection = new RTCPeerConnection({ iceServers: [{ urls: [...stun] }] });
  let settle: (channels: Channels) => void = () => {};
  let fail: (error: Error) => void = () => {};
  const open = new Promise<Channels>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  let drops = 0;
  connection.addEventListener('connectionstatechange', () => {
    const state = connection.connectionState;
    if (state === 'failed') fail(new Error('connection_failed'));
    if (state === 'disconnected' || state === 'failed') drops += 1;
  });
  const pending = new Map<string, RTCDataChannel>();
  const adopt = (channel: RTCDataChannel) => {
    channel.binaryType = 'arraybuffer';
    channel.addEventListener('open', () => {
      pending.set(channel.label, channel);
      const reliable = pending.get('reliable');
      const views = pending.get('views');
      if (!reliable || !views) return;
      settle({
        reliable: wrap(reliable, connection),
        views: wrap(views, connection),
        ice: () => selectedIce(connection),
        drops: () => drops,
      });
    });
  };
  return {
    open,
    async offer() {
      adopt(connection.createDataChannel('reliable', { ordered: true }));
      adopt(connection.createDataChannel('views', { ordered: false, maxRetransmits: 0 }));
      await connection.setLocalDescription(await connection.createOffer());
      await gathered(connection);
      return connection.localDescription?.sdp ?? '';
    },
    async answer(offer) {
      connection.addEventListener('datachannel', (event) => adopt(event.channel));
      await connection.setRemoteDescription({ type: 'offer', sdp: offer });
      await connection.setLocalDescription(await connection.createAnswer());
      await gathered(connection);
      return connection.localDescription?.sdp ?? '';
    },
    async accept(answer) {
      await connection.setRemoteDescription({ type: 'answer', sdp: answer });
    },
    close() {
      connection.close();
    },
  };
}

function gathered(connection: RTCPeerConnection): Promise<void> {
  if (connection.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      connection.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = () => {
      if (connection.iceGatheringState === 'complete') done();
    };
    const timer = setTimeout(done, GATHER_MS);
    connection.addEventListener('icegatheringstatechange', check);
  });
}

/** Messages that arrive before a listener are kept. The guest hello can land early. */
function wrap(channel: RTCDataChannel, connection: RTCPeerConnection): Channel {
  const handlers: ((data: string | Uint8Array) => void)[] = [];
  const backlog: (string | Uint8Array)[] = [];
  channel.addEventListener('message', (event) => {
    const data = typeof event.data === 'string' ? event.data : new Uint8Array(event.data as ArrayBuffer);
    if (handlers.length === 0) backlog.push(data);
    for (const handler of handlers) handler(data);
  });
  return {
    send(data) {
      if (channel.readyState !== 'open') return;
      if (typeof data === 'string') channel.send(data);
      else channel.send(copyBytes(data));
    },
    onMessage(handler) {
      handlers.push(handler);
      for (const data of backlog.splice(0)) handler(data);
      return () => {
        const at = handlers.indexOf(handler);
        if (at >= 0) handlers.splice(at, 1);
      };
    },
    onClose(handler) {
      let fired = false;
      const once = () => {
        if (fired) return;
        fired = true;
        handler();
      };
      channel.addEventListener('close', once);
      connection.addEventListener('connectionstatechange', () => {
        const state = connection.connectionState;
        if (state === 'disconnected' || state === 'failed' || state === 'closed') once();
      });
    },
    close() {
      channel.close();
    },
  };
}

/** In-process peers for tests. An offer names a slot; accepting the answer opens the host side. */
export function memoryPeers(): () => Peer {
  const offers = new Map<string, (channels: Channels) => void>();
  const answers = new Map<string, () => void>();
  let next = 0;
  return () => {
    let settle: (channels: Channels) => void = () => {};
    const open = new Promise<Channels>((resolve) => {
      settle = resolve;
    });
    let ends: [Channels, Channels] | null = null;
    return {
      open,
      async offer() {
        const slot = `memory-offer-${next++}`;
        offers.set(slot, settle);
        return slot;
      },
      async answer(offer) {
        const openHost = offers.get(offer);
        if (!openHost) throw new Error('unknown offer');
        offers.delete(offer);
        const hostSide = memoryChannels();
        const guestSide = memoryChannels();
        link(hostSide, guestSide);
        ends = [hostSide, guestSide];
        const answer = `memory-answer-${next++}`;
        answers.set(answer, () => openHost(hostSide));
        settle(guestSide);
        return answer;
      },
      async accept(answer) {
        const openHost = answers.get(answer);
        if (!openHost) throw new Error('unknown answer');
        answers.delete(answer);
        openHost();
      },
      close() {
        for (const side of ends ?? []) {
          side.reliable.close();
          side.views.close();
        }
      },
    };
  };
}

interface MemoryChannel extends Channel {
  deliver(data: string | Uint8Array): void;
  shut(): void;
  other?: MemoryChannel;
}

function memoryChannels(): Channels & { reliable: MemoryChannel; views: MemoryChannel } {
  return { reliable: memoryChannel(), views: memoryChannel(), ice: async () => null, drops: () => 0 };
}

function memoryChannel(): MemoryChannel {
  const handlers: ((data: string | Uint8Array) => void)[] = [];
  const closers: (() => void)[] = [];
  const backlog: (string | Uint8Array)[] = [];
  let closed = false;
  const channel: MemoryChannel = {
    send(data) {
      if (closed || !channel.other) return;
      const copy = typeof data === 'string' ? data : copyBytes(data);
      const target = channel.other;
      queueMicrotask(() => target.deliver(copy));
    },
    onMessage(handler) {
      handlers.push(handler);
      for (const data of backlog.splice(0)) handler(data);
      return () => {
        const at = handlers.indexOf(handler);
        if (at >= 0) handlers.splice(at, 1);
      };
    },
    onClose(handler) {
      closers.push(handler);
    },
    close() {
      if (closed) return;
      channel.shut();
      channel.other?.shut();
    },
    deliver(data) {
      if (closed) return;
      if (handlers.length === 0) backlog.push(data);
      for (const handler of handlers) handler(data);
    },
    shut() {
      if (closed) return;
      closed = true;
      for (const closer of closers) closer();
    },
  };
  return channel;
}

function link(
  a: Channels & { reliable: MemoryChannel; views: MemoryChannel },
  b: Channels & { reliable: MemoryChannel; views: MemoryChannel },
): void {
  a.reliable.other = b.reliable;
  b.reliable.other = a.reliable;
  a.views.other = b.views;
  b.views.other = a.views;
}

function copyBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return copy;
}

function iceKind(value: unknown): IceKind {
  if (value === 'host' || value === 'srflx' || value === 'prflx' || value === 'relay') return value;
  return 'unknown';
}

async function selectedIce(connection: RTCPeerConnection): Promise<IceEnds | null> {
  const stats = await connection.getStats();
  let localId: string | undefined;
  let remoteId: string | undefined;
  stats.forEach((report) => {
    if (report.type !== 'candidate-pair') return;
    const pair = report as RTCIceCandidatePairStats;
    const current = 'selected' in pair && pair.selected === true;
    if (current || (pair.nominated && pair.state === 'succeeded')) {
      localId = pair.localCandidateId;
      remoteId = pair.remoteCandidateId;
    }
  });
  if (!localId && !remoteId) return null;
  const local = localId ? stats.get(localId) : undefined;
  const remote = remoteId ? stats.get(remoteId) : undefined;
  return {
    local: iceKind(local && 'candidateType' in local ? local.candidateType : null),
    remote: iceKind(remote && 'candidateType' in remote ? remote.candidateType : null),
  };
}
