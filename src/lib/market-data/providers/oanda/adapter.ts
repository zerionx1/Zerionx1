import { z } from "zod";

export const credentials = z.object({
  account: z.string().regex(/^\d{3}-\d{3}-\d{6,12}-\d{3}$/),
  token: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{32,256}$/),
  environment: z.enum(["practice", "live"]),
});
export type Credentials = z.infer<typeof credentials>;
export const symbol = z.string().regex(/^[A-Z0-9]{1,24}_[A-Z0-9]{1,16}$/);
const positive = z.coerce.number().positive().finite();
const price = z.object({
  instrument: symbol,
  time: z.string(),
  tradeable: z.boolean().optional(),
  status: z.string().optional(),
  bids: z.array(z.object({ price: positive })).default([]),
  asks: z.array(z.object({ price: positive })).default([]),
});
export function quote(raw: unknown, name: string) {
  const p = price.parse(raw);
  const bid = p.bids[0]?.price,
    ask = p.asks[0]?.price;
  if (
    p.instrument !== name ||
    !Number.isFinite(Date.parse(p.time)) ||
    !bid ||
    !ask ||
    ask < bid
  )
    return null;
  return {
    bid,
    ask,
    time: p.time,
    tradeable: p.tradeable ?? p.status === "tradeable",
  };
}
export class Denied extends Error {}
export class OandaMarketDataProvider {
  constructor(private auth: Credentials) {}
  private async request(path: string, stream = false, init: RequestInit = {}) {
    const host =
      this.auth.environment === "practice" ? "fxpractice" : "fxtrade";
    const url =
      "https://" +
      (stream ? "stream" : "api") +
      "-" +
      host +
      ".oanda.com/v3" +
      path;
    const r = await fetch(url, {
      ...init,
      redirect: "error",
      cache: "no-store",
      signal: init.signal ?? AbortSignal.timeout(8000),
      headers: {
        Authorization: "Bearer " + this.auth.token,
        "Content-Type": "application/json",
      },
    });
    if ([401, 403, 404].includes(r.status)) throw new Denied();
    if (!r.ok) throw new Error("OANDA request failed");
    return r;
  }
  private get base() {
    return "/accounts/" + this.auth.account;
  }
  async summary() {
    const { account } = z
      .object({
        account: z.object({
          id: z.string(),
          currency: z.string(),
          balance: z.string(),
          marginAvailable: z.string(),
          openTradeCount: z.number(),
          pendingOrderCount: z.number(),
          unrealizedPL: z.string(),
        }),
      })
      .parse(await (await this.request(this.base + "/summary")).json());
    if (account.id !== this.auth.account) throw new Denied();
    return account;
  }
  async instruments() {
    const { instruments } = z
      .object({
        instruments: z.array(
          z.object({
            name: symbol,
            displayPrecision: z.number().int().min(0).max(12),
            minimumTradeSize: positive,
            maximumOrderUnits: positive,
          }),
        ),
      })
      .parse(await (await this.request(this.base + "/instruments")).json());
    return instruments;
  }
  async historical(name: string) {
    const { candles } = z
      .object({
        candles: z.array(
          z.object({
            time: z.string(),
            mid: z.object({
              o: positive,
              h: positive,
              l: positive,
              c: positive,
            }),
          }),
        ),
      })
      .parse(
        await (
          await this.request(
            "/instruments/" +
              symbol.parse(name) +
              "/candles?granularity=M5&count=300&price=M",
          )
        ).json(),
      );
    return candles.map(({ time, mid }) => ({
      time,
      open: mid.o,
      high: mid.h,
      low: mid.l,
      close: mid.c,
    }));
  }
  async snapshot(name: string) {
    const r = await this.request(
      this.base + "/pricing?instruments=" + symbol.parse(name),
    );
    return quote((await r.json()).prices[0], name);
  }
  async stream(name: string, signal: AbortSignal) {
    const r = await this.request(
      this.base + "/pricing/stream?instruments=" + symbol.parse(name),
      true,
      { signal },
    );
    if (!r.body) throw new Error("No price stream");
    let chunk = "";
    return r.body.pipeThrough(new TextDecoderStream()).pipeThrough(
      new TransformStream<string, Uint8Array>({
        transform(s, c) {
          chunk += s;
          const lines = chunk.split("\n");
          chunk = lines.pop() ?? "";
          if (chunk.length > 65536) throw new Error("Bad price stream");
          for (const line of lines) {
            if (!line.trim()) continue;
            const raw = JSON.parse(line);
            if (raw.type !== "PRICE") continue;
            const q = quote(raw, name);
            if (q)
              c.enqueue(new TextEncoder().encode(JSON.stringify(q) + "\n"));
          }
        },
      }),
    );
  }
  async submitPractice(order: Record<string, unknown>) {
    if (this.auth.environment !== "practice") throw new Denied();
    const r = await this.request(this.base + "/orders", false, {
      method: "POST",
      body: JSON.stringify({ order }),
    });
    const data = await r.json();
    if (data.orderFillTransaction?.id)
      return "Filled #" + String(data.orderFillTransaction.id);
    if (data.orderCancelTransaction) return "Cancelled by broker";
    throw new Error("Check broker");
  }
}
