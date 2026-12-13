import { readdir,readFile,access } from "node:fs/promises";
import { join,basename } from "node:path";
const retired=[
  "src/app/agent-finalization.css",
  "src/app/home-luxury-fix.css",
  "src/app/payment-upgrade-flow.css",
  "src/app/phase-14-live.css",
  "src/app/phase-15-ai.css",
  "src/app/phase-16-billing.css",
  "src/app/phase-17-cms.css",
  "src/app/phase-18-pro-max.css",
  "src/app/phase-19-fno.css",
  "src/app/phase-2.css",
  "src/app/phase4-chart-flow.css",
  "src/app/referral-final.css",
  "src/app/trading-workflow-final.css",
  "src/app/trading-workspace-v2.css",
  "src/app/zerion-final-four.css",
  "src/app/zerion-four-color-lock.css",
  "src/app/zerion-repair-v3.css",
  "src/app/zerion-strict-four.css",
  "src/app/zerion-v4-completion.css",
  "src/styles/repair-pack4-chart.css",
  "src/styles/repair-pack4-final-ui.css",
  "src/styles/repair-pack4-notifications.css",
  "src/styles/zerion-final-integrated.css",
  "APPLY_FINAL_PREPUSH_FIXES.sh",
  "APPLY_PHASE_11.sh",
  "APPLY_PHASE_12.sh",
  "APPLY_PHASE_13.sh",
  "APPLY_PHASE_14.sh",
  "APPLY_PHASE_15.sh",
  "APPLY_PHASE_16.sh",
  "APPLY_PHASE_17.sh",
  "APPLY_PHASE_18.sh",
  "APPLY_PHASE_19.sh"
];
const names=retired.map(path=>basename(path));
const violations=[];
async function scan(dir){
 for(const entry of await readdir(dir,{withFileTypes:true})){
  const path=join(dir,entry.name);
  if(entry.isDirectory())await scan(path);
  else if(/\.(ts|tsx|js|jsx|mjs|cjs|css|json|yml|yaml|sh|py)$/.test(path)&&!path.endsWith("check-retired-styles.mjs")){
   const content=await readFile(path,"utf8");
   for(const hit of names.filter(name=>content.includes(name)))violations.push(path+" -> "+hit);
  }
 }
}
for(const path of retired){
 let exists=true;try{await access(path)}catch{exists=false}
 if(exists)throw new Error("Retired file still tracked: "+path);
}
for(const dir of ["src","scripts",".github/workflows"])await scan(dir);
if(violations.length)throw new Error("Retired file references:\n"+violations.join("\n"));
console.log("Retired styles and patch installers are absent; no references in application, scripts or workflows.");
