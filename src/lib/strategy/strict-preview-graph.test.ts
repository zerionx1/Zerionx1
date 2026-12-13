import {describe,it,expect} from "vitest";
import {compilePreviewGraph,evaluatePreviewGraph} from "./strict-preview-graph";
import {strategySnapshotChecksum} from "./versioned-snapshot";
import type {StrategyDefinition,StrategyNode} from "@/types/strategy";
function fixture():StrategyDefinition{
 const configs:StrategyNode["config"][]=[{symbol:"BTC/USDT"},{indicator:"sma",period:3},{operator:"gt"},{riskPct:1,stopLossPct:2},{side:"long"},{riskMultiple:2}];
 const kinds=["source","indicator","condition","risk","entry","exit"] as const;
 const nodes=kinds.map((kind,i)=>({id:"n"+i,kind,label:"ignored",x:0,y:0,config:configs[i]!}));
 return {id:"s",ownerId:"u",name:"Explicit graph",description:"",markets:["crypto"],symbols:["BTC/USDT"],timeframe:"1m",status:"paper-ready",nodes,edges:nodes.slice(1).map((n,i)=>({id:"e"+i,source:nodes[i]!.id,target:n.id})),risk:{riskPerTradePct:1,maxDailyLossPct:3,maxOpenPositions:1,minRiskReward:2,stopLossMode:"fixed",takeProfitMode:"risk-multiple"},tags:[],version:1,createdAt:"",updatedAt:""};
}
const instrument="coindcx:B-BTC_USDT";
const candles=[1,2,3,4,5].map(close=>({time:"",open:close,high:close,low:close,close}));
describe("explicit versioned preview graph",()=>{
 it("uses configured condition, direction and period",()=>{const s=fixture();expect(evaluatePreviewGraph(compilePreviewGraph(s,instrument),candles).signal).toBe("long");s.nodes[2]!.config.operator="lt";expect(evaluatePreviewGraph(compilePreviewGraph(s,instrument),candles).signal).toBe("flat")});
 it("rejects disconnected, ambiguous, unsupported and mismatched graphs",()=>{const s=fixture();expect(()=>compilePreviewGraph(s,"coindcx:B-ETH_USDT")).toThrow();s.edges[0]!.target="n5";expect(()=>compilePreviewGraph(s,instrument)).toThrow();const t=fixture();t.nodes[1]!.config.indicator="ADX";expect(()=>compilePreviewGraph(t,instrument)).toThrow()});
 it("rejects unsupported risk and extra configuration",()=>{const s=fixture();s.nodes[3]!.config.riskPct=2;expect(()=>compilePreviewGraph(s,instrument)).toThrow();const t=fixture();t.nodes[2]!.config.other=true;expect(()=>compilePreviewGraph(t,instrument)).toThrow()});
 it("attests exact version and contents independent of object key order",()=>{expect(strategySnapshotChecksum(1,{a:1,b:2})).toBe(strategySnapshotChecksum(1,{b:2,a:1}));expect(strategySnapshotChecksum(1,{a:1})).not.toBe(strategySnapshotChecksum(2,{a:1}));expect(strategySnapshotChecksum(1,{a:1})).not.toBe(strategySnapshotChecksum(1,{a:2}))});
});
