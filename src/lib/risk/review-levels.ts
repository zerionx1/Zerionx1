import {tradeGeometry,type TradeSide} from "./trade-geometry";
export function reviewLevels(side:TradeSide,entry:number,scannerStop:number,stop:unknown,target:unknown){
 if(typeof stop!=="number"||typeof target!=="number")return null;
 const g=tradeGeometry(side,entry,stop,target);
 if(!g.valid||!Number.isFinite(g.riskReward)||g.risk>Math.abs(entry-scannerStop)+1e-9||g.riskReward+1e-9<3)return null;
 return {stopLoss:stop,takeProfit:target,riskReward:g.riskReward};
}
