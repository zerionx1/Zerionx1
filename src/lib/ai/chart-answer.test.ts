import {chartAnswer} from "./chart-answer";
import {expect,it} from "vitest";
const levels="BUY\nTrigger: candle closes above range\nEntry: 1,010\nSL: 1,000\nTarget: 1,040";
it("renders conditional chart levels",()=>expect(chartAnswer(levels)).toContain("1:3.00"));
it("suppresses low reward ideas",()=>expect(chartAnswer(levels.replace("1,040","1,020"))).toMatch(/^WAIT/));
it("rejects wrong-side stops",()=>expect(chartAnswer(levels.replace("BUY","SELL"))).toMatch(/^WAIT/));
it("does not turn a checklist into a signal",()=>expect(chartAnswer("Please provide your stop")).toMatch(/^WAIT/));
