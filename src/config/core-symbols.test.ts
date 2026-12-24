import { it,expect } from "vitest";
import {coreSymbols,symbolKey} from "./core-symbols";
it("matches the provider index keys to the six different home cards",()=>{
 expect(["NIFTY","NIFTY BANK","XAUUSD","XRPUSDT","BTCUSDT","ETHUSDT"].map(symbolKey)).toEqual(coreSymbols.map(symbolKey));
 expect(new Set(coreSymbols.map(symbolKey)).size).toBe(6);
 expect(symbolKey("NIFTY NEXT 50")).not.toEqual(symbolKey("NIFTY"));
 expect(symbolKey("NIFTY BANK FUT")).not.toEqual(symbolKey("BANKNIFTY"));
});
