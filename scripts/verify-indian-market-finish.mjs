import fs from "node:fs";
const checks = [
  ["src/lib/brokers/upstox-policy.ts", "UPSTOX_SEARCH_MAX_RECORDS = 30"],
  ["src/lib/brokers/upstox-client.ts", "UPSTOX_ANALYTICS_TOKEN"],
  ["src/lib/market-data/providers/upstox/instrument-map.ts", "NSE_INDEX|Nifty 50"],
  ["src/lib/market-data/providers/upstox/instrument-map.ts", "NSE_EQ|INE002A01018"],
  ["src/lib/market-data/providers/upstox/instrument-resolver.ts", "records: 30"],
  ["src/lib/market-data/providers/upstox/candle-normalizer.ts", "sort((a, b) => a[0] - b[0])"],
  ["src/app/api/markets/provider-health/route.ts", "optionChain"],
  ["src/app/api/markets/search/route.ts", "markIndianStaticUnavailable"],
  ["src/app/api/markets/options/route.ts", "resolveIndianInstrument"],
  ["src/lib/market-data/candle-service.ts", "resolveIndianInstrument"],
  ["src/components/markets/market-chart-terminal.tsx", "providerAvailability"],
  ["src/components/markets/zerion-provider-chart.tsx", "provider-backed instrument"],
  ["src/workers/realtime-worker.ts", "UPSTOX_ALLOW_OAUTH_MARKET_FALLBACK"],
  [".env.example", "UPSTOX_ANALYTICS_TOKEN="],
];
let failed = 0;
for (const [file, needle] of checks) {
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const ok = text.includes(needle);
  console.log(`${ok ? "PASS" : "FAIL"} ${file} :: ${needle}`);
  if (!ok) failed += 1;
}
if (failed) process.exit(1);
console.log(`Indian market production-finish static wiring: ${checks.length}/${checks.length} PASS`);
