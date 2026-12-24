import {describe,it,expect} from "vitest";
import {paperMoney} from "./display-money";
const now=Date.parse("2026-12-24T04:00:00Z"),rate={rate:100,observedAt:new Date(now).toISOString()};
describe("INR primary paper balance",()=>{
 it("shows INR and USD equivalent without changing capital",()=>{const m=paperMoney(10000,"INR",rate,now);expect(m.primary).toContain("10,000");expect(m.secondary).toContain("100.00");});
 it("does not invent an exchange rate",()=>{expect(paperMoney(10000,"INR",null,now).secondary).toBeNull();expect(paperMoney(100,"USD",rate,now+21000).primary).toBe("INR equivalent unavailable");});
 it("preserves zero and does not invent missing balances",()=>{expect(paperMoney(0,"INR",rate,now).primary).toContain("0.00");expect(paperMoney(null,"INR",rate,now).primary).toBe("Unavailable");});
});
