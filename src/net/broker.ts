import mqtt from 'mqtt';

/**
 * Publish/subscribe used only for the handshake. Payloads are already sealed,
 * so the broker is trusted with delivery and nothing else.
 */
export interface Broker {
  publish(topic: string, payload: string): void;
  /** Returns a function that ends this subscription. */
  subscribe(topic: string, onMessage: (payload: string) => void): () => void;
  close(): void;
}

/**
 * Public brokers that accept MQTT over secure WebSocket.
 * They are a convenience, not a promise of service. test.mosquitto.org is not used.
 */
export const PUBLIC_BROKERS: readonly string[] = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

/** One MQTT.js connection. Messages are QoS 0 and are not retained. */
export function mqttBroker(url: string): Broker {
  const client = mqtt.connect(url, { reconnectPeriod: 2000, connectTimeout: 8000, clean: true });
  const handlers = new Map<string, Set<(payload: string) => void>>();
  client.on('message', (topic, payload) => {
    for (const handler of handlers.get(topic) ?? []) handler(payload.toString());
  });
  client.on('error', () => {});
  return {
    publish(topic, payload) {
      client.publish(topic, payload, { qos: 0, retain: false });
    },
    subscribe(topic, onMessage) {
      let set = handlers.get(topic);
      if (!set) {
        set = new Set();
        handlers.set(topic, set);
        client.subscribe(topic, { qos: 0 });
      }
      set.add(onMessage);
      return () => {
        set.delete(onMessage);
        if (set.size > 0) return;
        handlers.delete(topic);
        client.unsubscribe(topic);
      };
    },
    close() {
      handlers.clear();
      client.end(true);
    },
  };
}

/**
 * Send every handshake to each broker and listen on each one.
 * The same payload heard twice is delivered once. If one broker is blocked,
 * the other can still complete the handshake.
 */
export function fanOut(brokers: readonly Broker[]): Broker {
  return {
    publish(topic, payload) {
      for (const broker of brokers) broker.publish(topic, payload);
    },
    subscribe(topic, onMessage) {
      const seen = new Set<string>();
      const stops = brokers.map((broker) => broker.subscribe(topic, (payload) => {
        if (seen.has(payload)) return;
        seen.add(payload);
        onMessage(payload);
      }));
      return () => {
        for (const stop of stops) stop();
      };
    },
    close() {
      for (const broker of brokers) broker.close();
    },
  };
}

/** In-process broker for tests. Delivery is deferred, like a network. */
export function memoryHub(): { client(): Broker; published: { topic: string; payload: string }[] } {
  const listeners = new Map<string, Set<(payload: string) => void>>();
  const published: { topic: string; payload: string }[] = [];
  return {
    published,
    client() {
      const mine = new Set<() => void>();
      return {
        publish(topic, payload) {
          published.push({ topic, payload });
          for (const listener of [...(listeners.get(topic) ?? [])]) queueMicrotask(() => listener(payload));
        },
        subscribe(topic, onMessage) {
          let set = listeners.get(topic);
          if (!set) {
            set = new Set();
            listeners.set(topic, set);
          }
          set.add(onMessage);
          const stop = () => {
            set.delete(onMessage);
            mine.delete(stop);
          };
          mine.add(stop);
          return stop;
        },
        close() {
          for (const stop of [...mine]) stop();
        },
      };
    },
  };
}
