import fs from "node:fs";
const checks={
 aiPreserved:fs.existsSync("src/app/api/ai/chat/route.ts")&&fs.existsSync("src/lib/agents/powerx-client.ts"),
 mt5StagedConnection:fs.existsSync("src/lib/brokers/mt5-connection-service.ts"),
 notificationFallback:fs.readFileSync("src/app/api/notifications/inbox/route.ts","utf8").includes("ephemeral"),
 userRiskReward:!fs.readFileSync("src/lib/execution/opportunity-executor.ts","utf8").includes("below 1:3"),
 paperSettlement:fs.readFileSync("src/app/api/paper/positions/route.ts","utf8").includes("target-reached"),
 oldFixpacks:fs.existsSync("fixpacks")?fs.readdirSync("fixpacks").filter(x=>/^ZerionX1_FixPack_.*\.zip$/i.test(x)).length:0,
};
console.table(checks);if(!checks.aiPreserved||!checks.mt5StagedConnection||!checks.notificationFallback||!checks.userRiskReward||!checks.paperSettlement||checks.oldFixpacks)process.exit(1);
