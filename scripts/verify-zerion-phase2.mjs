import fs from "node:fs";
const required=[
 ["src/lib/brokers/mt5-connection-service.ts","stageMt5Connection"],
 ["src/lib/brokers/mt5-connection-service.ts","verifyStagedMt5Connection"],
 ["src/app/api/brokers/mt5-verify/route.ts","pending"],
 ["src/app/api/brokers/route.ts","stageMt5Connection"],
 ["src/components/brokers/broker-connection-center.tsx","Retry saved verification"],
 ["src/app/api/markets/search/route.ts","FOREX_FALLBACK"],
];
let failed=false;for(const [file,needle] of required){const t=fs.existsSync(file)?fs.readFileSync(file,"utf8"):"";if(!t.includes(needle)){console.error("[missing]",file,needle);failed=true}else console.log("[ok]",file)}if(failed)process.exit(1);console.log("Phase 2 static wiring verification passed.");
