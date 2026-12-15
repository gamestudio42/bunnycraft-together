import type { Broker } from './broker.ts';
import { deriveKeys, open, seal } from './crypto.ts';
import type { Channels, Peer } from './peer.ts';

/** The host repeats its offer so a guest who opens the link a little later still hears one. */
export const REPUBLISH_MS = 3000;
/** How long either side waits for the other. */
export const HANDSHAKE_TIMEOUT_MS = 10 * 60 * 1000;
/** Offers older than this are ignored, so a recorded offer cannot be replayed later. */
export const OFFER_MAX_AGE_MS = 2 * 60 * 1000;
/**
 * A "room full" note can arrive just as the host starts waiting again.
 * A fresh offer during this window still wins. An addressed full is immediate.
 */
export const FULL_GRACE_MS = 1200;

interface Offer {
  kind: 'offer';
  from: string;
  sdp: string;
  at: number;
}

interface Answer {
  kind: 'answer';
  from: string;
  to: string;
  sdp: string;
}

interface Full {
  kind: 'full';
  to: string;
  at: number;
}

export interface Handshake {
  secret: Uint8Array;
  broker: Broker;
  peer: Peer;
  timeoutMs?: number;
  republishMs?: number;
  fullGraceMs?: number;
  now?: () => number;
}

/**
 * Host side. Publish a sealed offer until one sealed answer for this host arrives.
 * A later answer is told the room is full. Noise that does not open with the room key is ignored.
 */
export async function hostMatch(options: Handshake): Promise<Channels> {
  const { broker, peer } = options;
  const now = options.now ?? Date.now;
  const { topic, key } = await deriveKeys(options.secret);
  const id = sessionId();
  const sdp = await peer.offer();
  let answered = false;
  const stop = broker.subscribe(topic, (payload) => {
    void open(key, payload).then((value) => {
      if (!isAnswer(value) || value.to !== id) return;
      if (answered) {
        const note: Full = { kind: 'full', to: value.from, at: now() };
        void seal(key, note).then((sealed) => broker.publish(topic, sealed));
        return;
      }
      answered = true;
      void peer.accept(value.sdp).catch(() => {});
    }).catch(() => {});
  });
  const announce = () => {
    if (answered) return;
    const offer: Offer = { kind: 'offer', from: id, sdp, at: now() };
    void seal(key, offer).then((sealed) => broker.publish(topic, sealed));
  };
  announce();
  const timer = setInterval(announce, options.republishMs ?? REPUBLISH_MS);
  try {
    return await within(peer.open, options.timeoutMs ?? HANDSHAKE_TIMEOUT_MS);
  } finally {
    answered = true;
    clearInterval(timer);
    stop();
  }
}

/**
 * Guest side. Answer the first fresh offer, and answer again when the host repeats it.
 * A full room rejects this join. A wildcard full waits briefly in case a new offer follows.
 */
export async function joinMatch(options: Handshake): Promise<Channels> {
  const { broker, peer } = options;
  const now = options.now ?? Date.now;
  const { topic, key } = await deriveKeys(options.secret);
  const id = sessionId();
  let chosen: string | null = null;
  let answer: Promise<string> | null = null;
  let fullTimer: ReturnType<typeof setTimeout> | null = null;
  let stop = () => {};
  const grace = options.fullGraceMs ?? FULL_GRACE_MS;

  const result = new Promise<Channels>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), options.timeoutMs ?? HANDSHAKE_TIMEOUT_MS);
    const fail = (error: Error) => {
      clearTimeout(timer);
      if (fullTimer) clearTimeout(fullTimer);
      reject(error);
    };
    peer.open.then(
      (channels) => {
        clearTimeout(timer);
        if (fullTimer) clearTimeout(fullTimer);
        resolve(channels);
      },
      (error: unknown) => fail(error instanceof Error ? error : new Error(String(error))),
    );
    stop = broker.subscribe(topic, (payload) => {
      void open(key, payload).then(async (value) => {
        if (isFull(value) && (value.to === id || value.to === '*')) {
          if (value.to === id) {
            fail(new Error('room_full'));
            return;
          }
          if (chosen !== null || fullTimer) return;
          fullTimer = setTimeout(() => fail(new Error('room_full')), grace);
          return;
        }
        if (!isOffer(value) || now() - value.at > OFFER_MAX_AGE_MS) return;
        if (fullTimer) {
          clearTimeout(fullTimer);
          fullTimer = null;
        }
        if (chosen !== null && value.from !== chosen) return;
        if (chosen === null) {
          chosen = value.from;
          answer = peer.answer(value.sdp);
        }
        const reply: Answer = { kind: 'answer', from: id, to: value.from, sdp: await answer! };
        broker.publish(topic, await seal(key, reply));
      }).catch(() => {});
    });
  });

  try {
    return await result;
  } finally {
    stop();
    if (fullTimer) clearTimeout(fullTimer);
  }
}

/** Tell every later guest that this room already has two players. */
export async function announceRoomFull(secret: Uint8Array, broker: Broker, now: () => number = Date.now): Promise<void> {
  const { topic, key } = await deriveKeys(secret);
  const note: Full = { kind: 'full', to: '*', at: now() };
  broker.publish(topic, await seal(key, note));
}

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function sessionId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isOffer(value: unknown): value is Offer {
  return isRecord(value) && value.kind === 'offer' && typeof value.from === 'string' && typeof value.sdp === 'string' && typeof value.at === 'number';
}

function isAnswer(value: unknown): value is Answer {
  return isRecord(value) && value.kind === 'answer' && typeof value.from === 'string' && typeof value.to === 'string' && typeof value.sdp === 'string';
}

function isFull(value: unknown): value is Full {
  return isRecord(value) && value.kind === 'full' && typeof value.to === 'string' && typeof value.at === 'number';
}
