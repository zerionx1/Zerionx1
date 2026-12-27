import { gunzip } from "node:zlib";
import { promisify } from "node:util";
import {
  mapUpstoxInstrument,
  canonicalUpstoxKey,
  upstoxMarketKind,
  type UpstoxInstrumentRow,
} from "@/lib/market-data/providers/upstox/instrument-map";
import { fail, ok } from "@/lib/security/api-response";
const cache = new Map<
  string,
  { time: number; rows: Promise<UpstoxInstrumentRow[]> }
>();
async function download(exchange: string) {
  const r = await fetch(
    "https://assets.upstox.com/market-quote/instruments/exchange/" +
      exchange +
      ".json.gz",
    { cache: "no-store", signal: AbortSignal.timeout(14000) },
  );
  if (!r.ok) throw Error();
  const bytes = Buffer.from(await r.arrayBuffer());
  const rows: UpstoxInstrumentRow[] = JSON.parse(
    (bytes[0] === 31 ? await promisify(gunzip)(bytes) : bytes).toString(),
  );
  return rows
    .filter(
      (r) => r.instrument_key && (r.trading_symbol || r.short_name || r.name),
    )
    .sort(
      (a, b) =>
        Number(b.segment?.endsWith("_EQ") || false) -
          Number(a.segment?.endsWith("_EQ") || false) ||
        String(a.trading_symbol).localeCompare(String(b.trading_symbol)),
    );
}
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams,
    id = p.get("instrument"),
    exchange = id?.slice(7, 10) || p.get("exchange") || "NSE";
  if (!["NSE", "BSE", "MCX"].includes(exchange))
    return fail("INPUT", "Unknown exchange");
  const market = p.get("market"),
    query = (p.get("q") || "").trim().toUpperCase().slice(0, 100),
    page = Math.max(0, Math.floor(Number(p.get("page")) || 0));
  try {
    let entry = cache.get(exchange);
    if (!entry || Date.now() - entry.time > 3600000) {
      entry = {
        time: Date.now(),
        rows: download(exchange).catch((e) => {
          cache.delete(exchange);
          throw e;
        }),
      };
      cache.set(exchange, entry);
    }
    const canonical = query ? canonicalUpstoxKey(query) : undefined;
    const matches = (await entry.rows).filter((r) =>
      id
        ? "upstox:" + r.instrument_key === id
        : (!market || market === upstoxMarketKind(r)) &&
          (!query ||
            canonical === r.instrument_key ||
            [r.trading_symbol, r.name, r.short_name, r.instrument_key].some(
              (s) => s?.toUpperCase().includes(query),
            )),
    );
    if (query && !id) {
      function rank(r: UpstoxInstrumentRow) {
        const ticker = String(r.trading_symbol || "").toUpperCase();
        if (r.instrument_key === canonical || ticker === query) return 0;
        if (r.segment?.endsWith("_EQ") && r.instrument_type === "EQ") {
          if (ticker.startsWith(query)) return 1;
          return 2;
        }
        if (r.segment?.endsWith("_INDEX")) return 3;
        return 4;
      }
      matches.sort((a, b) => rank(a) - rank(b));
    }
    const response = ok(
      matches
        .slice(page * 40, page * 40 + 40)
        .map((row) => {
          const symbol =
            row.instrument_key === "NSE_INDEX|Nifty 50"
              ? "NIFTY 50"
              : row.instrument_key === "NSE_INDEX|Nifty Bank"
                ? "BANKNIFTY"
                : row.trading_symbol;
          return mapUpstoxInstrument({ ...row, trading_symbol: symbol });
        })
        .filter(Boolean),
    );
    response.headers.set("X-Total", String(matches.length));
    response.headers.set(
      "Cache-Control",
      "public, s-maxage=300, stale-while-revalidate=600",
    );
    return response;
  } catch {
    return fail(
      "PROVIDER",
      "Upstox directory unavailable. Retry in a moment.",
      503,
    );
  }
}
