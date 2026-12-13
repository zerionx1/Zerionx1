import { describe,it,expect } from "vitest";
import { evaluateEntryGate,EntryBlockedError } from "./entry-gate";
async function blocked(work:()=>Promise<void>,message:string){
 let result:unknown=null;
 try{await work()}catch(error){result=error;}
 expect(result).toBeInstanceOf(EntryBlockedError);
 expect((result as Error).message).toContain(message);
}
describe("entry safety",()=>{
 it("allows paper entries only when pause is off",async()=>{await expect(evaluateEntryGate("paper",async()=>({enabled:false}),false)).resolves.toBeUndefined()});
 it("blocks paused accounts",async()=>{await blocked(()=>evaluateEntryGate("paper",async()=>({enabled:true}),false),"emergency stop")});
 it("fails closed when persistence is unavailable",async()=>{await blocked(()=>evaluateEntryGate("paper",async()=>{throw new Error("database failure")},false),"Unable to verify")});
 it("blocks unverified live execution",async()=>{await blocked(()=>evaluateEntryGate("live",async()=>({enabled:false}),false),"Live trading is not available")});
});
