import "server-only";
import { executionPolicy } from "@/config/execution";
import { getKillSwitch } from "./kill-switch-store";
import { evaluateEntryGate } from "./entry-gate";
export { EntryBlockedError } from "./entry-gate";
export async function assertNewEntryAllowed(mode:"paper"|"live"){
 return evaluateEntryGate(mode,getKillSwitch,executionPolicy.allowLiveExecution);
}
export async function assertManualEntryAllowed(mode:"paper"|"live"){return evaluateEntryGate(mode,getKillSwitch,executionPolicy.allowManualLive)}
