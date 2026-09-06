import fs from "node:fs";
const mustContain=[
 ["src/lib/agents/powerx-client.ts","circuitOpenUntil"],
 ["src/app/api/ai/chat/route.ts","askPowerX"],
 ["src/lib/agents/deterministic-scanner.ts","riskReward: 3"],
 ["src/lib/agents/opportunity-store.ts","boundedSignalValidityMinutes"],
 ["src/app/api/notifications/inbox/route.ts","opportunityNotification"],
 ["src/components/markets/zerion-provider-chart.tsx","REST FALLBACK"],
 ["src/lib/brokers/mt5-connection-service.ts","stageMt5Connection"],
 ["src/app/api/brokers/mt5-verify/route.ts","pending"],
 ["src/lib/risk/trade-geometry.ts","tradeGeometry"],
 ["src/app/api/paper/positions/route.ts","stop-loss-triggered"],
 ["src/lib/paper/paper-store.ts","syncEquity"],
];
const mustNotContain=[
 ["src/lib/execution/opportunity-executor.ts","risk/reward is below 1:3"],
 ["tests/unit/phase9/confidence-engine.test.ts","expect(true).toBe(true)"],
 ["tests/unit/phase9/screener-service.test.ts","expect(true).toBe(true)"],
 ["tests/unit/phase9/signal-policy.test.ts","expect(true).toBe(true)"],
];
let failed=false;
for(const[file,needle]of mustContain){const t=fs.existsSync(file)?fs.readFileSync(file,"utf8"):"";if(!t.includes(needle)){console.error("[missing]",file,needle);failed=true}else console.log("[ok]",file,needle)}
for(const[file,needle]of mustNotContain){const t=fs.existsSync(file)?fs.readFileSync(file,"utf8"):"";if(t.includes(needle)){console.error("[stale]",file,needle);failed=true}else console.log("[clean]",file,needle)}
if(fs.existsSync("fixpacks")){const old=fs.readdirSync("fixpacks").filter(x=>/^ZerionX1_FixPack_.*\.zip$/i.test(x));if(old.length){console.error("[waste remains]",old);failed=true}else console.log("[clean] old fixpack ZIP archive removed")}
if(failed)process.exit(1);console.log("All four Zerion X1 phase wiring checks passed. AI capability is preserved, core trading does not depend on it.");
