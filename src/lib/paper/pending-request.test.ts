import { describe,it,expect } from "vitest";
import { preparePaperRequest,clearPaperRequest } from "./pending-request";
const first="abcd1234-abcd-4abc-8abc-abcdef123456",second="abcd1234-abcd-4abc-8abc-abcdef123457";
function storage(){const m=new Map<string,string>();return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v)},removeItem:(k:string)=>{m.delete(k)}}}
describe("persistent paper request reference",()=>{
 it("keeps the same key across reload and retry",()=>{const s=storage();expect(preparePaperRequest(s,"a","1","order",()=>first)).toBe(first);expect(preparePaperRequest(s,"a","1","order",()=>second)).toBe(first)});
 it("isolates accounts and blocks changed details or reset epochs",()=>{const s=storage();preparePaperRequest(s,"a","1","order",()=>first);expect(preparePaperRequest(s,"b","1","order",()=>second)).toBe(second);expect(()=>preparePaperRequest(s,"a","1","different",()=>second)).toThrow(/previous order/);expect(()=>preparePaperRequest(s,"a","2","order",()=>second)).toThrow(/account changed/)});
 it("clears only a matching resolved reference",()=>{const s=storage();preparePaperRequest(s,"a","1","order",()=>first);clearPaperRequest(s,"a",second);expect(preparePaperRequest(s,"a","1","order",()=>second)).toBe(first);clearPaperRequest(s,"a",first);expect(preparePaperRequest(s,"a","1","order",()=>second)).toBe(second)});
 it("fails closed when storage cannot persist",()=>{const s=storage();s.setItem=()=>{throw new Error("storage disabled")};expect(()=>preparePaperRequest(s,"a","1","order",()=>first)).toThrow()});
});
