import { WebSocket } from "ws";
import type { SocketLike } from "./socket";

type Listener = (...args: unknown[]) => void;
type Timer = ReturnType<typeof setTimeout>;

const MAX_FRAME = 4 * 1024 * 1024;
const MAX_QUEUE = 1024 * 1024;
const HANDSHAKE_TIMEOUT = 15_000;
const marketEvents = new Set(["new-trade", "price-change", "balance-update", "order-update", "trade-update"]);

// CoinDCX uses only default-namespace JSON events over Engine.IO v3 WebSocket.
// No arbitrary user URLs, polling, binary attachments, namespace multiplexing or ack RPCs.
export function createLegacyMarketSocket(endpoint: string): SocketLike {
  const url = new URL(endpoint);
  if (url.username || url.password || url.hash || (url.protocol !== "wss:" && !(url.protocol === "ws:" && url.hostname === "127.0.0.1"))) {
    throw new Error("CoinDCX transport requires TLS (except loopback tests)");
  }
  url.search = new URLSearchParams({ EIO: "3", transport: "websocket" }).toString();

  const listeners = new Map<string, Set<Listener>>();
  let ws: WebSocket | undefined;
  let stopped = false, ready = false, handshaken = false;
  let attempt = 0, pingInterval = 0, pingTimeout = 0;
  let handshake: Timer | undefined, heartbeat: Timer | undefined, pongDeadline: Timer | undefined, reconnect: Timer | undefined;

  function notify(event: string, ...args: unknown[]) {
    for (const listener of listeners.get(event) ?? []) {
      try { listener(...args); } catch { /* Isolate consumer failures from transport state. */ }
    }
  }
  function clearTimers() {
    clearTimeout(handshake); clearTimeout(heartbeat); clearTimeout(pongDeadline);
    handshake = heartbeat = pongDeadline = undefined;
  }
  function send(packet: string) {
    if (ws?.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > MAX_QUEUE) { ws.terminate(); return; }
    ws.send(packet, (error) => { if (error && ws?.readyState === WebSocket.OPEN) ws.terminate(); });
  }
  function abort(message: string) {
    notify("connect_error", new Error(message));
    ws?.terminate();
  }
  function schedulePing() {
    clearTimeout(heartbeat); clearTimeout(pongDeadline);
    heartbeat = setTimeout(() => {
      if (!handshaken || stopped) return;
      send("2");
      pongDeadline = setTimeout(() => abort("CoinDCX heartbeat timed out"), pingTimeout);
    }, pingInterval);
  }
  function connect() {
    if (stopped) return;
    const current = new WebSocket(url, {
      maxPayload: MAX_FRAME, perMessageDeflate: false,
      handshakeTimeout: HANDSHAKE_TIMEOUT, followRedirects: false,
    });
    ws = current;
    ready = false; handshaken = false;
    handshake = setTimeout(() => abort("CoinDCX handshake timed out"), HANDSHAKE_TIMEOUT);
    current.on("message", (raw, binary) => {
      if (ws !== current || stopped || binary) return;
      const frame = raw.toString();
      if (frame.startsWith("0")) {
        if (handshaken) { abort("Duplicate CoinDCX handshake"); return; }
        try {
          const data = JSON.parse(frame.slice(1)) as { sid?: unknown; pingInterval?: unknown; pingTimeout?: unknown };
          if (typeof data.sid !== "string" || !data.sid || typeof data.pingInterval !== "number" || typeof data.pingTimeout !== "number" ||
              !Number.isFinite(data.pingInterval) || !Number.isFinite(data.pingTimeout) ||
              data.pingInterval < 10 || data.pingInterval > 120_000 || data.pingTimeout < 10 || data.pingTimeout > 120_000) {
            abort("Invalid CoinDCX handshake"); return;
          }
          pingInterval = data.pingInterval; pingTimeout = data.pingTimeout;
          handshaken = true; schedulePing();
        } catch { abort("Malformed CoinDCX handshake"); }
        return;
      }
      if (!handshaken) return;
      if (frame === "3") { schedulePing(); return; }
      if (frame === "2") { send("3"); return; }
      if (frame === "1" || frame === "41") { current.close(); return; }
      if (frame === "40" && !ready) {
        clearTimeout(handshake); ready = true; attempt = 0; notify("connect"); return;
      }
      if (frame.startsWith("44")) { abort("CoinDCX namespace error"); return; }
      if (!ready || !frame.startsWith("42[")) return;
      try {
        const event: unknown = JSON.parse(frame.slice(2));
        if (Array.isArray(event) && typeof event[0] === "string" && marketEvents.has(event[0])) notify(event[0], ...event.slice(1, 9));
      } catch { /* Malformed or unsupported packets never reach consumers. */ }
    });
    current.on("error", () => {
      if (ws === current && !stopped) notify("connect_error", new Error("CoinDCX WebSocket error"));
    });
    current.on("close", () => {
      if (ws !== current) return;
      clearTimers();
      const wasReady = ready;
      ready = handshaken = false; ws = undefined;
      if (wasReady) notify("disconnect");
      if (stopped) return;
      const delay = Math.min(10_000, 1_000 * 2 ** Math.min(attempt++, 4));
      reconnect = setTimeout(connect, delay);
    });
  }

  const handle: SocketLike = {
    on(event, listener) {
      const handlers = listeners.get(event) ?? new Set<Listener>();
      handlers.add(listener); listeners.set(event, handlers); return handle;
    },
    emit(event, payload) {
      if (ready && !stopped && (event === "join" || event === "leave")) {
        const frame = "42" + JSON.stringify([event, payload]);
        if (Buffer.byteLength(frame) <= 16_384) send(frame);
      }
      return handle;
    },
    close() {
      if (stopped) return;
      stopped = true; clearTimers(); clearTimeout(reconnect);
      if (ws?.readyState === WebSocket.OPEN) { send("41"); ws.close(); }
      else ws?.terminate();
    },
  };
  // Callers attach their event handlers synchronously after constructing the socket.
  reconnect = setTimeout(connect, 0);
  return handle;
}
