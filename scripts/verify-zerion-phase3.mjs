import fs from "node:fs";
const required=[
 ["src/lib/risk/trade-geometry.ts","tradeGeometry"],
 ["src/app/api/chart/trade/route.ts","suggestedRiskReward:3"],
 ["src/app/api/agents/opportunities/[opportunityId]/approve/route.ts","suggestedRiskReward"],
 ["src/lib/execution/opportunity-executor.ts","invalid risk/reward geometry"],
 ["src/lib/paper/paper-store.ts","syncEquity"],
 ["src/app/api/paper/positions/route.ts","target-reached"],
 ["src/app/api/paper/orders/route.ts","RISK_CONFIRMATION_REQUIRED"],
 ["src/components/markets/chart-execution-panel.tsx","final R:R is your choice"],
];let failed=false;for(const [file,needle]of required){const t=fs.existsSync(file)?fs.readFileSync(file,"utf8"):"";if(!t.includes(needle)){console.error("[missing]",file,needle);failed=true}else console.log("[ok]",file)}if(failed)process.exit(1);console.log("Phase 3 static wiring verification passed.");
