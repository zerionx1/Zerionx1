export class EntryBlockedError extends Error {
 readonly code="ENTRY_BLOCKED";
 constructor(message:string){super(message);this.name="EntryBlockedError";}
}
export async function evaluateEntryGate(mode:"paper"|"live",load:()=>Promise<{enabled:boolean}>,allowLive:boolean){
 if(mode!=="paper"&&mode!=="live")throw new EntryBlockedError("Invalid trading mode.");
 if(mode==="live"&&!allowLive)throw new EntryBlockedError("Live trading is not available yet. Use paper trading.");
 let enabled:boolean;
 try{const state=await load();if(typeof state.enabled!=="boolean")throw new Error("Invalid safety state");enabled=state.enabled;}
 catch{throw new EntryBlockedError("Unable to verify your safety settings. New entries are paused.");}
 if(enabled)throw new EntryBlockedError("New entries are paused by your emergency stop.");
}
