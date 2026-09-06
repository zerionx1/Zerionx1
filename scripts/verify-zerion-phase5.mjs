import fs from "node:fs";
const must=[
 ["src/workers/background-ai-loop.ts","paper-settlement"],
 ["src/hooks/use-zerion-market-stream.ts","REST_FALLBACK_MS"],
 ["src/app/api/automation/paper-settlement/route.ts","settle_paper_position"],
 ["src/app/api/brokers/health/route.ts","exness-mt5"],
 ["src/components/portfolio/unified-positions-center.tsx","coindcx"],
 ["src/app/api/live/reconcile/route.ts","provider_status"],
 ["supabase/migrations/20260905_phase5_runtime_broker_integrity.sql","settle_paper_position"],
];
const errors=[];for(const[p,n]of must){if(!fs.existsSync(p))errors.push(`missing ${p}`);else if(!fs.readFileSync(p,"utf8").includes(n))errors.push(`${p} missing ${n}`)}
const bg=fs.readFileSync("src/workers/background-ai-loop.ts","utf8");if(bg.includes('import "server-only"'))errors.push("standalone realtime scan loop still imports server-only");
const worker=fs.readFileSync("src/workers/realtime-worker.ts","utf8");if(!worker.includes('type: "heartbeat"'))errors.push("realtime gateway heartbeat missing");
const types=fs.readFileSync("src/types/paper-trading.ts","utf8");if(!types.includes("instrumentId?: string"))errors.push("paper instrument identity missing");
if(errors.length){console.error(errors.join("\n"));process.exit(1)}console.log("Phase 5 runtime/broker wiring verified.");
