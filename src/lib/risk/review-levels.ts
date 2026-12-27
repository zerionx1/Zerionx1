import {tradeGeometry,type TradeSide} from "./trade-geometry";
export function reviewLevels(side:TradeSide,entry:number,_scannerStop:number,stop:unknown,target:unknown){
 if(typeof stop!=="number"||typeof target!=="number")return null;
 const g=tradeGeometry(side,entry,stop,target);
 if(!g.valid||!Number.isFinite(g.riskReward))return null;
 return {stopLoss:stop,takeProfit:target,riskReward:g.riskReward};
}
