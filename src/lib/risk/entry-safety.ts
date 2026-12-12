import "server-only";
import { executionPolicy } from "@/config/execution";
import { getKillSwitch } from "./kill-switch-store";
export class EntryBlockedError extends Error {
 readonly code="ENTRY_BLOCKED";
 constructor(message:string){super(message);this.name="EntryBlockedError";}
}
export async function assertNewEntryAllowed(mode:"paper"|"live"){
 if(mode!=="paper"&&mode!=="live")throw new EntryBlockedError("Invalid trading mode.");
 // The existing production execution policy is intentionally disabled until broker certification.
 if(mode==="live"&&!executionPolicy.allowLiveExecution)throw new EntryBlockedError("Live trading is not available yet. Use paper trading.");
 let enabled:boolean;
 try{enabled=(await getKillSwitch()).enabled;}catch{throw new EntryBlockedError("Unable to verify your safety settings. New entries are paused.");}
 if(enabled)throw new EntryBlockedError("New entries are paused by your emergency stop.");
}
