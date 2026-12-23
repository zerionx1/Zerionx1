import { describe,it,expect,vi } from "vitest";
import { BiquoteDemoClient, validateDemoOrder } from "./demo-client";
const quote={bid:3500,ask:3501,quality:"indicative"};
const contract={minVolume:0.01,maxVolume:100,volumeStep:0.01};
const order={symbol:"XAUUSD",side:"buy" as const,volume:1,stopLoss:3400,takeProfit:3600};
describe("Biquote virtual-only execution",()=>{
 it("validates one-lot gold targets against bid/ask and contract",()=>{expect(validateDemoOrder(order,quote,contract)).toEqual(order);expect(()=>validateDemoOrder({...order,volume:0.015},quote,contract)).toThrow();expect(()=>validateDemoOrder({...order,takeProfit:3500.5},quote,contract)).toThrow();expect(()=>validateDemoOrder(order,{...quote,quality:"stale"},contract)).toThrow();});
 it("passes native simulator SL/TP and lots without calling a live broker",async()=>{const fetcher=vi.fn(async()=>new Response(JSON.stringify({position:{id:1}}),{status:201}));const c=new BiquoteDemoClient(fetcher as unknown as typeof fetch);await c.order("bqd_test_account_key",order,"00000000-0000-4000-8000-000000000001");expect(fetcher).toHaveBeenCalledTimes(1);expect(fetcher).toHaveBeenCalledWith("https://biquote.io/api/demo/orders",expect.objectContaining({method:"POST",headers:expect.objectContaining({"X-Demo-Key":"bqd_test_account_key"}),body:expect.stringContaining('"takeProfit":3600')}));});
 it("does not retry failed mutation or accept real credentials",async()=>{const fetcher=vi.fn(async()=>new Response("{}",{status:503}));const c=new BiquoteDemoClient(fetcher as unknown as typeof fetch);await expect(c.close("bqd_test_account_key",1)).rejects.toThrow("503");await expect(c.close("real-broker-password",1)).rejects.toThrow();expect(fetcher).toHaveBeenCalledTimes(1);});
});
