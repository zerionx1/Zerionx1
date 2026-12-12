"use client";

import { useEffect, useMemo, useState } from "react";

export type ZerionFeedStatus = "LIVE" | "RECONNECTING" | "STALE" | "DISCONNECTED";
export type ZerionLiveQuote = {
  provider: "upstox" | "coindcx" | "forex";
  symbol: string;
  providerSymbol: string;
  instrumentId: string;
  timestamp: string;
  price: number;
  change: number;
  changePercent: number;
  previousClose: number;
  open: number;
  high: number;
  low: number;
  volume?: number;
  bid?: number;
  ask?: number;
  delayed?: boolean;
  transport?: "stream" | "rest";
};

type GatewayEnvelope = { type?: string; data?: unknown };
type Listener = () => void;
const norm = (v: string) => v.trim().toUpperCase();
const TRANSPORT_STALE_MS = 45_000;
const QUOTE_STALE_MS = 20_000;
const REST_FALLBACK_MS = 6_000;

function aliases(q: ZerionLiveQuote) {
  return [norm(q.instrumentId), norm(q.symbol), norm(q.providerSymbol), norm(q.symbol).replaceAll("/", ""), norm(q.symbol).replaceAll("-", "")];
}
function delay(attempt: number) {
  const base = Math.min(20_000, 750 * 2 ** Math.min(5, attempt));
  return Math.round(base * (0.8 + Math.random() * 0.4));
}
function providerFromInstrument(value: string): ZerionLiveQuote["provider"] {
  const v = value.toLowerCase();
  if (v.startsWith("forex:")) return "forex";
  if (v.startsWith("coindcx:") || v.startsWith("coindcx-futures:")) return "coindcx";
  return "upstox";
}
function quoteTime(q: ZerionLiveQuote | undefined) {
  const t = q ? Date.parse(q.timestamp) : 0;
  return Number.isFinite(t) ? t : 0;
}

class Gateway {
  socket: WebSocket | null = null;
  refs = new Map<string, number>();
  wireIds = new Map<string, string>();
  quotes = new Map<string, ZerionLiveQuote>();
  listeners = new Set<Listener>();
  reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  healthTimer: ReturnType<typeof setInterval> | null = null;
  fallbackTimer: ReturnType<typeof setInterval> | null = null;
  fallbackBusy = false;
  reconnectAttempt = 0;
  status: ZerionFeedStatus = "DISCONNECTED";
  lastQuoteAt = 0;
  lastGatewayMessageAt = 0;

  private url() { return process.env.NEXT_PUBLIC_ZERION_REALTIME_URL ?? "wss://zerionx1.onrender.com/realtime"; }
  private emit() { for (const listener of this.listeners) listener(); }
  private setStatus(value: ZerionFeedStatus) { if (value !== this.status) { this.status = value; this.emit(); } }
  private scheduleReconnect() {
    if (!this.refs.size || this.reconnectTimer) return;
    const wait = delay(this.reconnectAttempt++);
    this.reconnectTimer = setTimeout(() => { this.reconnectTimer = null; this.connect(); }, wait);
  }
  private ingest(value: unknown, fallbackInstrument?: string) {
    if (!value || typeof value !== "object") return null;
    const raw = value as Record<string, unknown>;
    const instrumentId = String(raw.instrumentId ?? fallbackInstrument ?? "").trim();
    const symbol = String(raw.symbol ?? instrumentId.replace(/^[^:]+:/, "")).trim();
    if (raw.source === "sample") return null;
    const price = Number(raw.price);
    if (!instrumentId || !symbol || !Number.isFinite(price) || price <= 0) return null;
    const providerRaw = String(raw.provider ?? providerFromInstrument(instrumentId));
    const provider: ZerionLiveQuote["provider"] = providerRaw === "forex" ? "forex" : providerRaw === "coindcx" ? "coindcx" : "upstox";
    const q: ZerionLiveQuote = {
      provider,
      instrumentId,
      symbol,
      providerSymbol: String(raw.providerSymbol ?? instrumentId.replace(/^[^:]+:/, "")),
      timestamp: String(raw.timestamp ?? ""),
      price,
      change: Number(raw.change ?? 0),
      changePercent: Number(raw.changePercent ?? 0),
      previousClose: Number(raw.previousClose ?? price),
      open: Number(raw.open ?? price),
      high: Number(raw.high ?? price),
      low: Number(raw.low ?? price),
      ...(Number.isFinite(Number(raw.volume)) ? { volume: Number(raw.volume) } : {}),
      ...(Number.isFinite(Number(raw.bid)) ? { bid: Number(raw.bid) } : {}),
      ...(Number.isFinite(Number(raw.ask)) ? { ask: Number(raw.ask) } : {}),
      delayed: Boolean(raw.delayed),
      transport: fallbackInstrument ? "rest" : "stream",
    };
    const timestamp = Date.parse(q.timestamp);
    if (!Number.isFinite(timestamp) || timestamp > Date.now() + 60_000) return null;
    const previous = this.quotes.get(norm(q.instrumentId));
    if (previous && quoteTime(previous) > timestamp) return null;
    for (const alias of aliases(q)) this.quotes.set(alias, q);
    this.lastQuoteAt = Math.max(this.lastQuoteAt, quoteTime(q) || Date.now());
    this.emit();
    return q;
  }
  private freshestWantedAt() {
    let latest = 0;
    for (const id of this.refs.keys()) latest = Math.max(latest, quoteTime(this.quotes.get(id)));
    return latest;
  }
  private async restFallback() {
    if (this.fallbackBusy || !this.refs.size) return;
    if (typeof document !== "undefined" && document.hidden) return;
    this.fallbackBusy = true;
    try {
      const ids = [...this.refs.keys()].filter(id => { const q = this.quotes.get(id); return !q || q.delayed || Date.now() - quoteTime(q) >= QUOTE_STALE_MS / 2; }).slice(0, 16);
      await Promise.all(ids.map(async (id) => {
        const current = this.quotes.get(id);
        if (current && Date.now() - quoteTime(current) < QUOTE_STALE_MS / 2) return;
        const response = await fetch(`/api/markets/${encodeURIComponent(this.wireIds.get(id) ?? id)}/quote`, { cache: "no-store", signal: AbortSignal.timeout(4_500) }).catch(() => null);
        if (!response?.ok) return;
        const body = await response.json().catch(() => ({}));
        this.ingest(body.data, this.wireIds.get(id) ?? id);
      }));
      const nowFresh = this.freshestWantedAt();
      if (nowFresh && Date.now() - nowFresh <= QUOTE_STALE_MS) this.setStatus("LIVE");
    } finally { this.fallbackBusy = false; }
  }
  private startTimers() {
    if (!this.healthTimer) this.healthTimer = setInterval(() => {
      if (!this.refs.size) return;
      if (this.socket?.readyState !== WebSocket.OPEN) { this.setStatus("RECONNECTING"); this.scheduleReconnect(); return; }
      const transportSilence = this.lastGatewayMessageAt ? Date.now() - this.lastGatewayMessageAt : Infinity;
      if (transportSilence > TRANSPORT_STALE_MS) {
        this.setStatus("RECONNECTING");
        try { this.socket.close(4000, "gateway-heartbeat-timeout"); } catch { this.socket = null; this.scheduleReconnect(); }
        return;
      }
      const quoteSilence = this.freshestWantedAt() ? Date.now() - this.freshestWantedAt() : Infinity;
      this.setStatus(quoteSilence > QUOTE_STALE_MS ? "STALE" : "LIVE");
    }, 3_000);
    if (!this.fallbackTimer) this.fallbackTimer = setInterval(() => void this.restFallback(), REST_FALLBACK_MS);
  }
  connect() {
    if (typeof window === "undefined" || !this.refs.size) return;
    if (this.socket?.readyState === WebSocket.OPEN || this.socket?.readyState === WebSocket.CONNECTING) return;
    this.setStatus("RECONNECTING");
    const socket = new WebSocket(this.url());
    this.socket = socket;
    socket.addEventListener("open", () => {
      this.reconnectAttempt = 0;
      this.lastGatewayMessageAt = Date.now();
      this.startTimers();
      const instruments = [...this.wireIds.values()];
      if (instruments.length) socket.send(JSON.stringify({ type: "subscribe", instruments }));
    });
    socket.addEventListener("message", (event) => {
      this.lastGatewayMessageAt = Date.now();
      try {
        const frame = JSON.parse(event.data) as GatewayEnvelope;
        if (frame.type === "snapshot" && Array.isArray(frame.data)) for (const item of frame.data) this.ingest(item);
        else if (frame.type === "quote") this.ingest(frame.data);
        const fresh = this.freshestWantedAt();
        this.setStatus(fresh && Date.now() - fresh <= QUOTE_STALE_MS ? "LIVE" : "STALE");
      } catch { /* malformed frame must not kill transport */ }
    });
    socket.addEventListener("error", () => { if (socket.readyState === WebSocket.OPEN) socket.close(); });
    socket.addEventListener("close", () => {
      if (this.socket === socket) this.socket = null;
      if (!this.refs.size) { this.setStatus("DISCONNECTED"); return; }
      this.setStatus("RECONNECTING");
      this.scheduleReconnect();
    });
  }
  forceReconnect() {
    if (!this.refs.size) return;
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (this.socket?.readyState === WebSocket.OPEN) {
      const instruments = [...this.wireIds.values()];
      if (instruments.length) this.socket.send(JSON.stringify({ type: "subscribe", instruments }));
      void this.restFallback();
      return;
    }
    this.connect();
  }
  subscribe(instruments: string[], listener: Listener) {
    this.listeners.add(listener);
    const wanted = [...new Map(instruments.map(value => [norm(value), value.trim()] as const).filter(([key]) => Boolean(key))).entries()];
    const added: string[] = [];
    for (const [id, wire] of wanted) { const count = this.refs.get(id) ?? 0; this.refs.set(id, count + 1); if (count === 0) { this.wireIds.set(id, wire); added.push(wire); } }
    this.connect(); this.startTimers(); void this.restFallback();
    if (added.length && this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "subscribe", instruments: added }));
    return () => {
      this.listeners.delete(listener);
      const removed: string[] = [];
      for (const [id] of wanted) { const count = this.refs.get(id) ?? 0; if (count <= 1) { this.refs.delete(id); removed.push(this.wireIds.get(id) ?? id); this.wireIds.delete(id); } else this.refs.set(id, count - 1); }
      if (removed.length && this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: "unsubscribe", instruments: removed }));
      if (!this.refs.size) {
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        if (this.healthTimer) clearInterval(this.healthTimer);
        if (this.fallbackTimer) clearInterval(this.fallbackTimer);
        this.reconnectTimer = this.healthTimer = this.fallbackTimer = null;
        this.socket?.close(); this.socket = null; this.lastGatewayMessageAt = 0; this.setStatus("DISCONNECTED");
      }
    };
  }
  quoteFor(values: string[]) { for (const value of values.map(norm)) { const quote = this.quotes.get(value); if (quote) return quote; } return null; }
  snapshot(wanted: Set<string>) { const out: Record<string, ZerionLiveQuote> = {}; for (const id of wanted) { const quote = this.quotes.get(id); if (quote) out[id] = quote; } return { quotes: out }; }
}

const gateway = new Gateway();
if (typeof window !== "undefined") {
  window.addEventListener("online", () => gateway.forceReconnect());
  document.addEventListener("visibilitychange", () => { if (!document.hidden) gateway.forceReconnect(); });
}
export function subscribeZerionRealtime(instruments: string[], listener: (quote: ZerionLiveQuote | null) => void) {
  const notify = () => listener(gateway.quoteFor(instruments)); const off = gateway.subscribe(instruments, notify); notify(); return off;
}
export function useZerionMarketStream(instruments: string[]) {
  const key = JSON.stringify([...new Set(instruments.map(v => v.trim()).filter(Boolean))].sort());
  const wire = useMemo(() => JSON.parse(key) as string[], [key]);
  const wanted = useMemo(() => new Set(wire.map(norm)), [wire]);
  const [, render] = useState(0);
  useEffect(() => { if (!wanted.size) return; return gateway.subscribe(wire, () => render(v => v + 1)); }, [wanted, wire]);
  return gateway.snapshot(wanted).quotes;
}
export function useZerionFeedStatus() {
  const [, render] = useState(0);
  useEffect(() => { const listener = () => render(v => v + 1); gateway.listeners.add(listener); return () => { gateway.listeners.delete(listener); }; }, []);
  return { status: gateway.status, lastQuoteAt: gateway.lastQuoteAt, lastGatewayMessageAt: gateway.lastGatewayMessageAt, transportOpen: gateway.socket?.readyState === WebSocket.OPEN, dataFresh: Boolean(gateway.lastQuoteAt && Date.now() - gateway.lastQuoteAt <= QUOTE_STALE_MS) };
}
