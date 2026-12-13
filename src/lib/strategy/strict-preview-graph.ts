import type { Candle } from "@/types/market";
import type { StrategyDefinition,StrategyNode } from "@/types/strategy";
import {previewPair} from "./signal-preview-input";
export type PreviewGraph={period:number;indicator:"ema"|"sma";operator:"gt"|"lt"|"crosses-above"|"crosses-below";side:"long"|"short";riskPct:number;stopPct:number;rewardMultiple:number};
const finite=(x:unknown):x is number=>typeof x==="number"&&Number.isFinite(x);
function allowedConfig(node:StrategyNode,keys:string[]){return Object.keys(node.config??{}).every(k=>keys.includes(k));}
// Deliberately support one explicit chain only. No label inference, ignored nodes or fallback orders.
export function compilePreviewGraph(s:StrategyDefinition,instrumentId:string):PreviewGraph{
 if(!s||!Array.isArray(s.nodes)||!Array.isArray(s.edges)||s.nodes.length!==6||s.edges.length!==5)throw Error("Unsupported graph");
 const order=["source","indicator","condition","risk","entry","exit"] as const;
 const nodes=order.map(kind=>s.nodes.find(n=>n.kind===kind));
 if(nodes.some(n=>!n)||new Set(s.nodes.map(n=>n.id)).size!==6||new Set(s.edges.map(e=>e.id)).size!==5)throw Error("Invalid graph nodes");
 for(let i=0;i<5;i++)if(!s.edges.some(e=>e.source===nodes[i]!.id&&e.target===nodes[i+1]!.id&&!e.sourceHandle&&!e.targetHandle))throw Error("Unsupported graph topology");
 const [source,ind,condition,risk,entry,exit]=nodes as [StrategyNode,StrategyNode,StrategyNode,StrategyNode,StrategyNode,StrategyNode];
 const pair=previewPair("crypto",String(source.config.symbol??""));
 if(!pair||instrumentId!=="coindcx:"+pair||!Array.isArray(s.symbols)||!s.symbols.some(v=>previewPair("crypto",v)===pair)||!s.markets.includes("crypto"))throw Error("Instrument mismatch");
 if(!allowedConfig(source,["symbol"])||!allowedConfig(ind,["indicator","period"])||!allowedConfig(condition,["operator"])||!allowedConfig(risk,["riskPct","stopLossPct"])||!allowedConfig(entry,["side"])||!allowedConfig(exit,["riskMultiple"]))throw Error("Unsupported graph configuration");
 const period=ind.config.period,indicator=ind.config.indicator,operator=condition.config.operator,side=entry.config.side,riskPct=risk.config.riskPct,stopPct=risk.config.stopLossPct,rewardMultiple=exit.config.riskMultiple;
 if(!finite(period)||!Number.isInteger(period)||period<2||period>50||(indicator!=="ema"&&indicator!=="sma")||(operator!=="gt"&&operator!=="lt"&&operator!=="crosses-above"&&operator!=="crosses-below")||(side!=="long"&&side!=="short"))throw Error("Unsupported indicator or condition");
 if(!s.risk||!finite(riskPct)||riskPct<=0||riskPct>5||riskPct!==s.risk.riskPerTradePct||!finite(stopPct)||stopPct<=0||stopPct>=100||s.risk.stopLossMode!=="fixed"||s.risk.takeProfitMode!=="risk-multiple"||!finite(s.risk.maxDailyLossPct)||s.risk.maxDailyLossPct<riskPct||s.risk.maxDailyLossPct>100||!finite(s.risk.maxOpenPositions)||!Number.isInteger(s.risk.maxOpenPositions)||s.risk.maxOpenPositions<1||!finite(s.risk.minRiskReward)||s.risk.minRiskReward<=0||!finite(rewardMultiple)||rewardMultiple<s.risk.minRiskReward)throw Error("Unsupported graph risk settings");
 return {period,indicator,operator,side,riskPct,stopPct,rewardMultiple};
}
export function evaluatePreviewGraph(graph:PreviewGraph,candles:Candle[]){
 if(candles.length<graph.period+2||candles.some(c=>!finite(c.close)||c.close<=0))throw Error("Insufficient valid candles");
 const values=candles.map(c=>c.close);
 const indicator=(rows:number[])=>graph.indicator==="sma"?rows.slice(-graph.period).reduce((a,b)=>a+b,0)/graph.period:rows.slice(graph.period).reduce((a,b)=>a+(b-a)*2/(graph.period+1),rows.slice(0,graph.period).reduce((a,b)=>a+b,0)/graph.period);
 const price=values.at(-1)!,prev=values.at(-2)!,current=indicator(values),prior=indicator(values.slice(0,-1));
 const matches=graph.operator==="gt"?price>current:graph.operator==="lt"?price<current:graph.operator==="crosses-above"?prev<=prior&&price>current:prev>=prior&&price<current;
 if(!finite(current)||!finite(prior))throw Error("Non-finite indicator");
 return {signal:matches?graph.side:"flat" as const,price,reason:matches?"Explicit graph condition matched":"Explicit graph condition not met"};
}
