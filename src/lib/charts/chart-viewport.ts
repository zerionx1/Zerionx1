import type { Candle } from "@/types/market";
export function chartViewport(length:number, requestedCount:number, requestedPan:number) {
 const count=Math.min(length,Math.max(10,Math.min(300,Math.round(requestedCount))));
 const pan=Math.max(0,Math.min(length-count,Math.round(requestedPan)));
 const end=length-pan;return {start:end-count,end,count,pan};
}
export function chartPriceRange(candles:Candle[]) {
 const valid=candles.filter(c=>Number.isFinite(c.low)&&Number.isFinite(c.high)&&c.low>0&&c.high>=c.low);
 if(!valid.length)return {lo:0,hi:1,range:1};
 const min=Math.min(...valid.map(c=>c.low)),max=Math.max(...valid.map(c=>c.high));
 const pad=Math.max((max-min)*.09,Math.abs(max)*.0002,1e-8);
 return {lo:min-pad,hi:max+pad,range:max-min+pad*2};
}
export function chartGeometry(width:number,height:number,indicators:ReadonlySet<string>) {
 const right=width<480?76:100,left=10,top=24;
 const rsiH=indicators.has("rsi")?75:0,macdH=indicators.has("macd")?75:0,volumeH=indicators.has("volume")?64:0,atrH=indicators.has("atr")?65:0;
 const chartW=Math.max(1,width-left-right),plotW=chartW*.94,chartH=Math.max(100,height-top-30-rsiH-macdH-volumeH-atrH);
 return {right,left,top,chartW,plotW,chartH,rsiH,macdH,volumeH,atrH};
}
