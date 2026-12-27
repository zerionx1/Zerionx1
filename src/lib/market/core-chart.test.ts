import {it,expect} from "vitest";
import {chartMatch,matchMt5,chartSearch} from "./core-chart";
import {reversals} from "../agents/reversal";
import type {MarketInstrument} from "@/types/market";
it("matches a single MT5 suffix without changing the broker's order symbol",()=>{
 const m={symbol:"XAUUSDm"};
 expect(matchMt5([m],"XAUUSD")).toEqual(m);
 expect(matchMt5([m,{symbol:"XAUUSDc"}],"XAUUSD")).toBeUndefined();
 expect(matchMt5([m],"EURUSD")).toBeUndefined();
});
it("rejects cross-market and alternate-contract matches",()=>{
 const indian={symbol:"NIFTY BANK",id:"upstox:NSE_INDEX|Nifty Bank",market:"indian-index"} as MarketInstrument;
 expect(chartMatch([indian],"BANKNIFTY")).toEqual(indian);
 expect(chartMatch([indian],"XAUUSD")).toBeUndefined();
 expect(chartMatch([indian],"BANKNIFTY","upstox:NSE_FO|7")).toBeUndefined();
 expect(chartSearch("BTC/USDT")).toContain("workspace=crypto");
 expect(chartSearch("XAUUSD")).toContain("workspace=forex");
});
it("warns only on adverse moves or a strong opposing signal",()=>{
 const active=[{id:"a",symbol:"NIFTY",direction:"long-watch",analysis:{tradePlan:{entry:100,stopLoss:90}}}];
 const q={symbol:"NIFTY 50",direction:"neutral",confidence:80,price:102};
 expect(reversals(active,[q])).toHaveLength(0);
 expect(reversals(active,[{...q,price:93}])).toHaveLength(1);
 expect(reversals(active,[{...q,direction:"short-watch"}])).toHaveLength(1);
});
