import { spawnSync } from "node:child_process";
const run=spawnSync(process.execPath,["scripts/verify-zerion-four-phase.mjs"],{stdio:"inherit"});if(run.status!==0)process.exit(run.status??1);console.log("Phase 4 static wiring verification passed.");
