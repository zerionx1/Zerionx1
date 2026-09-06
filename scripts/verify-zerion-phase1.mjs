import fs from "node:fs";
const required = [
  ["src/lib/agents/powerx-client.ts", "circuitOpenUntil"],
  ["src/lib/agents/opportunity-store.ts", "publishingSuppressed: false"],
  ["src/lib/agents/opportunity-store.ts", "boundedSignalValidityMinutes"],
  ["src/app/api/notifications/inbox/route.ts", "ephemeral"],
  ["src/components/notifications/agent-opportunity-inbox.tsx", "loadError"],
  ["src/components/markets/zerion-provider-chart.tsx", "REST FALLBACK"],
  ["src/workers/background-ai-loop.ts", "ZERION_SCAN_INTERVAL_MS"],
];
let failed=false;
for (const [file, needle] of required) { const text=fs.existsSync(file)?fs.readFileSync(file,"utf8"):""; if(!text.includes(needle)){console.error("[missing]",file,needle);failed=true}else console.log("[ok]",file); }
if(failed) process.exit(1);
console.log("Phase 1 static wiring verification passed.");
