import { describe, expect, it } from "vitest";
import { liveAccountMetrics } from "./live-account-display";
describe("live account cards", () => {
  it("never displays a demo MT5 balance as live", () => {
    const result=liveAccountMetrics("exness-mt5",{broker:"exness-mt5",environment:"demo",account:{balance:10000,currency:"USD"}});
    expect(result.metrics).toEqual([]);
    expect(result.message).toMatch(/not a real-money account/);
  });
  it("uses real broker currency and distinguishes absent from zero", () => {
    const result=liveAccountMetrics("exness-mt5",{broker:"exness-mt5",environment:"real",account:{balance:0,currency:"USD"},positions:{positions:[]}});
    expect(result.metrics).toEqual([{label:"Balance",value:"USD 0"},{label:"Equity",value:"Unavailable"},{label:"Free margin",value:"Unavailable"},{label:"Open positions",value:"0"}]);
  });
  it("rejects mismatched broker responses during switching",()=>{
    expect(liveAccountMetrics("upstox",{broker:"coindcx",balances:[]}).metrics).toEqual([]);
  });
  it("does not combine crypto currencies or invent missing position counts",()=>{
    const result=liveAccountMetrics("coindcx",{broker:"coindcx",balances:[{currency:"BTC",balance:1},{currency:"USDT",balance:20}]});
    expect(result.metrics.map(metric=>metric.value)).toEqual(["2","Unavailable","BTC 1","USDT 20"]);
  });
});
