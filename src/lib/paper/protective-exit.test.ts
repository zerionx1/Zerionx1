import { describe,it,expect } from "vitest";
import { protectiveExit } from "./protective-exit";
import { executableQuote } from "@/lib/market-data/executable-quote";
import type { PaperPosition } from "@/types/paper-trading";
import type { MarketQuote } from "@/types/market";
const position={id:"p",instrumentId:"upstox:NSE_EQ|TEST",quantity:10,stopLoss:95,targetPrice:110} as PaperPosition;
const quote={instrumentId:position.instrumentId!,price:90,source:"provider",delayed:false,timestamp:new Date().toISOString()} as MarketQuote;
describe("paper protection",()=>{
 it("uses the observed price rather than a fictional stop fill during a gap",()=>expect(protectiveExit(position,quote)).toEqual({reason:"stop-loss",price:90}));
 it("works for short positions",()=>expect(protectiveExit({...position,quantity:-10,stopLoss:105,targetPrice:95},quote)).toEqual({reason:"target",price:90}));
 it("rejects stale, sample and mismatched instrument prices",()=>{
 expect(protectiveExit(position,{...quote,timestamp:"2020-01-01T00:00:00Z"})).toBeNull();
 expect(protectiveExit(position,{...quote,source:"sample"})).toBeNull();
 expect(executableQuote({...quote,instrumentId:"another"},position.instrumentId)).toBe(false);
 });
});
