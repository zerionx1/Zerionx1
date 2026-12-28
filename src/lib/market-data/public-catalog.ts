import "server-only";
import type { MarketInstrument } from "@/types/market";
import { CircuitBreaker } from "@/lib/resilience/circuit-breaker";
const local = new Map<string, { until: number; rows: MarketInstrument[] }>();
const pending = new Map<string, Promise<MarketInstrument[]>>();
const breaker = new CircuitBreaker(3, 30000);
async function redis(args: string[]) {
  const url = process.env.UPSTASH_REDIS_REST_URL,
    token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url?.startsWith("https://") || !token || !breaker.canExecute()) return;
  try {
    const r = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(400),
      cache: "no-store",
      redirect: "error",
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
      body: JSON.stringify(args),
    });
    if (!r.ok) throw Error();
    const result = await r.json();
    if (result.error) throw Error();
    breaker.recordSuccess();
    return result.result;
  } catch {
    breaker.recordFailure();
  }
}
// Only public CoinDCX symbol metadata, never user positions, auth, balances or trade prices.
export async function publicSymbols(
  query: string,
  load: () => Promise<MarketInstrument[]>,
) {
  const term = query.trim().toUpperCase();
  if (!/^[A-Z0-9_ /.-]{1,64}$/.test(term)) return load();
  const key = "zx:catalog:v1:" + term;
  const hit = local.get(key);
  if (hit && hit.until > Date.now()) return hit.rows;
  const same = pending.get(key);
  if (same) return same;
  const work = (async () => {
    let rows: MarketInstrument[] | undefined;
    const cached = await redis(["GET", key]);
    if (typeof cached === "string")
      try {
        const value = JSON.parse(cached);
        if (
          Array.isArray(value) &&
          value.every(
            (x) => x.market === "crypto" && /^coindcx(-futures)?:/.test(x.id),
          )
        )
          rows = value;
      } catch {}
    if (!rows) {
      rows = await load();
      if (rows.length)
        await redis(["SET", key, JSON.stringify(rows), "EX", "60"]);
    }
    if (rows.length) {
      if (local.size >= 256) local.delete(local.keys().next().value!);
      local.set(key, { rows, until: Date.now() + 15000 });
    }
    return rows;
  })();
  pending.set(key, work);
  try {
    return await work;
  } finally {
    pending.delete(key);
  }
}
