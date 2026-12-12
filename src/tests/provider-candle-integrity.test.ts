import {describe,it,expect} from "vitest";
import {normalizeProviderCandles} from "@/lib/market-data/provider-candle-integrity";
const row={time:"2025-01-01T00:00:00Z",open:10,high:12,low:9,close:11};
describe("provider candles",()=>{
 it("rejects bad timestamps and impossible prices",()=>expect(normalizeProviderCandles([{...row,time:"invalid"},{...row,high:8},{...row,close:NaN}])).toEqual([]));
 it("deduplicates and sorts",()=>expect(normalizeProviderCandles([{...row,time:"2025-01-02T00:00:00Z"},row,{...row,close:12}]).map(c=>c.close)).toEqual([12,11]));
});
