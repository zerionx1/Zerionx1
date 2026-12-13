import { describe,it,expect } from "vitest";
import { paperRequestIdentity } from "./request-identity";
import type { PaperOrderInput } from "@/lib/validation/paper-order";
const key="abcd1234-abcd-4abc-8abc-abcdef123456";
const input:PaperOrderInput={instrumentId:"upstox:NSE_EQ|TEST",symbol:"TEST",market:"indian-equity",side:"buy",type:"market",quantity:2,stopLoss:95};
describe("paper order request identity",()=>{
 it("stabilizes retries and key casing",()=>expect(paperRequestIdentity(key,input)).toEqual(paperRequestIdentity(key.toUpperCase(),{...input})));
 it("changes fingerprint for different order details",()=>expect(paperRequestIdentity(key,input)?.fingerprint).not.toEqual(paperRequestIdentity(key,{...input,quantity:3})?.fingerprint));
 it("rejects malformed keys",()=>{expect(()=>paperRequestIdentity("x,y",input)).toThrow();expect(paperRequestIdentity(null,input)).toBeNull()});
});
