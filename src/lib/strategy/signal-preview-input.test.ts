import {describe,it,expect} from "vitest";
import {completedPreviewCandles,previewPair} from "./signal-preview-input";
const now=Date.now()-60000;
const rows=Array.from({length:61},(_,i)=>({time:new Date(now-(60-i)*60000).toISOString(),open:100,high:102,low:99,close:101}));
describe("scheduled signal input",()=>{
 it("allows only explicit supported spot pairs",()=>{expect(previewPair("crypto","BTC/USDT")).toBe("B-BTC_USDT");expect(previewPair("forex","BTC/USDT")).toBeNull();expect(previewPair("crypto","coindcx-futures:B-BTC_USDT")).toBeNull()});
 it("excludes incomplete candles",()=>expect(completedPreviewCandles(rows,"1m",now+1000)).toHaveLength(60));
 it("rejects stale, missing or wrong-interval data",()=>{expect(completedPreviewCandles(rows,"1m",now+600000)).toEqual([]);expect(completedPreviewCandles(rows.filter((_,i)=>i!==40),"1m",now+1000)).toEqual([]);expect(completedPreviewCandles(rows,"3m",now)).toEqual([])});
});
