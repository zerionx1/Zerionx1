import {describe,expect,it} from "vitest";
import {dcxTrade,displayPnl,usableTick} from "./display-tick";
import {mergeLiveQuoteIntoCandles} from "./live-candle-builder";
import type {ZerionLiveQuote} from "@/hooks/use-zerion-market-stream";

describe("market ticks and estimated P&L",()=>{
 const now=Date.now(),trade={T:now,p:"64500.25",s:"B-BTC_USDT",pr:"spot"};
 const spot="coindcx:B-BTC_USDT";
 const tick={instrumentId:spot,timestamp:new Date(now).toISOString(),price:64500.25,delayed:false};
 it("reads a JSON wrapped trade",()=>expect(dcxTrade({data:JSON.stringify(trade)})?.price).toBe(64500.25));
 it("isolates futures from spot",()=>expect(dcxTrade({...trade,pr:"f"})?.instrumentId).toBe("coindcx-futures:B-BTC_USDT"));
 it("rejects unclassified trades",()=>expect(dcxTrade({...trade,pr:undefined})).toBeNull());
 it("does not retime old trades",()=>expect(dcxTrade({...trade,T:now-60000})).toBeNull());
 it("rejects malformed frames",()=>expect(dcxTrade("{")).toBeNull());
 it("rejects invalid prices",()=>expect(dcxTrade({...trade,p:"Infinity"})).toBeNull());
 it("accepts a matching fresh quote",()=>expect(usableTick(tick,spot,now)).toBe(true));
 it("rejects another contract",()=>expect(usableTick(tick,"coindcx-futures:B-BTC_USDT",now)).toBe(false));
 it("rejects delayed prices",()=>expect(usableTick({...tick,delayed:true},spot,now)).toBe(false));
 it("expires stale marks",()=>expect(usableTick(tick,spot,now+20000)).toBe(false));
 it("rejects future times",()=>expect(usableTick(tick,spot,now-2000)).toBe(false));
 it("applies locked INR conversion once",()=>expect(displayPnl(101,100,2,84)).toBe(168));
 it("prices shorts with signed quantity",()=>expect(displayPnl(101,100,-2)).toBe(-2));
 it("preserves fractional crypto size",()=>expect(displayPnl(101,100,.001)).toBe(.001));
 it("does not display infinity",()=>expect(displayPnl(101,100,Infinity)).toBeNull());
 it("retains history and avoids mutating the current candle",()=>{
  const last={time:tick.timestamp,high:120,low:90,open:105,close:110};
  const first={...last,time:new Date(now-60000).toISOString()};
  const next=mergeLiveQuoteIntoCandles([first,last],tick as ZerionLiveQuote,"1m");
  expect(next[0]).toBe(first);expect(next[1]?.high).toBe(tick.price);expect(last.close).toBe(110);
 });
});
