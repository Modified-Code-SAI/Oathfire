// The wire between a player's game and the match server. It is a small
// interface so that tests can swap in a pretend network, and so that a slow
// connection can be imitated on a fast one.

export interface Transport {
  send(data: Uint8Array | string): void;
  close(): void;
  onOpen: () => void;
  onMessage: (data: Uint8Array | string) => void;
  /** Called once, with a plain-language reason when one is known. */
  onClose: (reason: string) => void;
}

/** A real connection to the match server. Works in a browser and in Node 22 or newer. */
export const openSocket = (url: string): Transport => {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  let closed = false;
  const transport: Transport = {
    send(data) {
      if (ws.readyState !== WebSocket.OPEN) return;
      // The copy matters: the caller reuses its buffer, and a socket may send later.
      ws.send(typeof data === 'string' ? data : data.slice());
    },
    close() {
      ws.close();
    },
    onOpen: () => {},
    onMessage: () => {},
    onClose: () => {},
  };
  const finish = (reason: string): void => {
    if (closed) return;
    closed = true;
    transport.onClose(reason);
  };
  ws.onopen = () => transport.onOpen();
  ws.onmessage = (e: MessageEvent) => {
    transport.onMessage(typeof e.data === 'string' ? e.data : new Uint8Array(e.data as ArrayBuffer));
  };
  ws.onerror = () => finish('Could not reach the match server.');
  ws.onclose = () => finish('The connection to the match server was lost.');
  return transport;
};

export interface LagOptions {
  /** Round trip delay to add, in milliseconds. Half is added in each direction. */
  latencyMs: number;
  /** Extra random delay on each message, up to this many milliseconds. */
  jitterMs?: number;
}

/**
 * Wraps a connection so every message is held back, to feel what play is like
 * on a slow line. Messages still arrive in order, as they do on a real one.
 */
export const withLag = (inner: Transport, lag: LagOptions, rng: () => number = Math.random): Transport => {
  const half = Math.max(0, lag.latencyMs) / 2;
  const jitter = Math.max(0, lag.jitterMs ?? 0);
  let lastUp = 0, lastDown = 0;
  const due = (last: number): number => Math.max(last, performance.now() + half + rng() * jitter);

  const outer: Transport = {
    send(data) {
      const copy = typeof data === 'string' ? data : data.slice();
      lastUp = due(lastUp);
      setTimeout(() => inner.send(copy), lastUp - performance.now());
    },
    close() {
      inner.close();
    },
    onOpen: () => {},
    onMessage: () => {},
    onClose: () => {},
  };
  inner.onOpen = () => outer.onOpen();
  inner.onClose = (reason) => outer.onClose(reason);
  inner.onMessage = (data) => {
    lastDown = due(lastDown);
    setTimeout(() => outer.onMessage(data), lastDown - performance.now());
  };
  return outer;
};
