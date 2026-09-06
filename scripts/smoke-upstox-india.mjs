const base = (process.env.ZERION_SMOKE_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
async function get(path) {
  const response = await fetch(`${base}${path}`, { headers: process.env.ZERION_SMOKE_COOKIE ? { cookie: process.env.ZERION_SMOKE_COOKIE } : {} });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}
function assert(condition, message) { if (!condition) throw new Error(message); }

const cases = [
  ["NIFTY 50", "NSE_INDEX|Nifty 50"],
  ["RELIANCE", "NSE_EQ|INE002A01018"],
  ["BANKNIFTY", "NSE_INDEX|Nifty Bank"],
];
for (const [query, key] of cases) {
  const search = await get(`/api/markets/search?q=${encodeURIComponent(query)}`);
  assert(search.response.ok, `${query} search failed: ${JSON.stringify(search.body.error ?? search.body)}`);
  const rows = search.body.data ?? [];
  const hit = rows.find((row) => row.id === `upstox:${key}`);
  assert(hit, `${query} did not resolve canonical provider key ${key}`);
  const quote = await get(`/api/markets/${encodeURIComponent(hit.id)}/quote`);
  assert(quote.response.ok && Number(quote.body.data?.price) > 0, `${query} quote invalid`);
  const candles = await get(`/api/markets/${encodeURIComponent(hit.id)}/candles?timeframe=5m`);
  assert(candles.response.ok && (candles.body.data?.candles?.length ?? 0) > 0, `${query} candles empty`);
  console.log(`PASS ${query}: ${hit.id}, quote=${quote.body.data.price}, candles=${candles.body.data.candles.length}`);
}
const options = await get(`/api/markets/options?underlying=${encodeURIComponent("NIFTY 50")}`);
assert(options.response.ok, `NIFTY options failed: ${JSON.stringify(options.body.error ?? options.body)}`);
assert((options.body.data?.expiries?.length ?? 0) > 0, "NIFTY options returned no expiries");
assert((options.body.data?.chain?.length ?? 0) > 0, "NIFTY option chain is empty");
const hasCall = options.body.data.chain.some((row) => row.call_options?.instrument_key);
const hasPut = options.body.data.chain.some((row) => row.put_options?.instrument_key);
assert(hasCall && hasPut, "NIFTY option chain missing CE/PE provider contracts");
console.log(`PASS NIFTY OPTIONS: expiries=${options.body.data.expiries.length}, chain=${options.body.data.chain.length}`);
