import {describe,it,expect} from "vitest";
import {profiles,rules,studyPlot,evaluateRule,validSetting} from "./chart-rules";
import {reviewLevels} from "../risk/review-levels";
import {safeEndpoint} from "../notifications/push-endpoint";
import {paperMoney} from "../forex-paper/display-money";
const bars=Array.from({length:360},(_,i)=>{
 const close=i<160?100+Math.sin(i/6)*10+Math.cos(i/2):100+(i-160)*.18+(i%37===0?16:i%23===0?-3:0);
 return {time:new Date(i*60000).toISOString(),open:close,close,high:close+.5,low:close-.4,volume:i+1};
});
describe("chart signals",()=>{
 for(const [name,[fast,slow]] of Object.entries(profiles))for(const [rule,[title]] of rules.entries()){
  it(name+" · "+title+" never reads future bars",()=>{
   const s={name,fast,slow,rule,id:name+rule,hidden:false};
   expect(validSetting(s)).toBe(true);
   const full=evaluateRule(bars,s);
   expect(full.filter(x=>x.index<110)).toEqual(evaluateRule(bars.slice(0,110),s));
   expect(full.every(x=>x.index>=slow)).toBe(true);
   expect(full.length).toBeGreaterThan(0);
  });
 }
 it("detects breakouts and rejects invalid parameters",()=>{
  const s={id:"1",rule:1,name:"test",fast:4,slow:12,hidden:false};
  expect(evaluateRule([...Array.from({length:160},()=>bars[0]!),{...bars[0]!,close:190,high:191}],s).at(-1)).toEqual({index:160,side:"up"});
  expect(validSetting({...s,fast:12})).toBe(false);
  expect(validSetting({...s,rule:99})).toBe(false);
 });
});
describe("mobile safety",()=>{
 it("supports custom targets without widening risk",()=>{
  expect(reviewLevels("buy",100,95,97,115)?.riskReward).toBe(5);
  expect(reviewLevels("sell",100,105,103,91)?.riskReward).toBe(3);
  expect(reviewLevels("buy",100,95,90,140)?.riskReward).toBe(4);
  expect(reviewLevels("sell",100,105,103,101)).toBeNull();
  expect(reviewLevels("buy",100,95,98,105)?.riskReward).toBe(2.5);
  expect(reviewLevels("buy",100,95,NaN,115)).toBeNull();
 });
 it("rejects off-provider subscriptions",()=>{
  expect(safeEndpoint("https://fcm.googleapis.com/fcm/send/token")).toBe(true);
  expect(safeEndpoint("https://fcm.googleapis.com.example.org/token")).toBe(false);
  expect(safeEndpoint("http://localhost:8080/")).toBe(false);
 });
 it("labels daily reference values and expires stale conversions",()=>{
  const date="2026-12-21T00:00:00Z";
  const q={observedAt:date,reference:"Frankfurter" as const,rate:100};
  expect(paperMoney(1000,"INR",q,Date.parse(date)+86400000).secondary).toContain("Frankfurter 2026-12-21");
  expect(paperMoney(1000,"INR",q,Date.parse(date)+5*86400000).secondary).toBeNull();
 });
});

it("projects every preset from the same closed bars as its signals",()=>{
 for(const [rule] of rules.entries()){
  const s={name:"test",fast:9,slow:21,rule,id:"a",hidden:false};
  const plot=studyPlot(bars,s);
  expect(plot.points).toEqual(evaluateRule(bars,s));
  expect(plot.lines.length).toBeGreaterThan(0);
  expect(plot.lines.map(line=>line.slice(0,110))).toEqual(studyPlot(bars.slice(0,110),s).lines);
  expect(plot.lines.every(line=>line.slice(21).every(Number.isFinite))).toBe(true);
 }
});
