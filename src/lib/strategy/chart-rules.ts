import type { Candle } from "@/types/market";
export const rules=[
 ["EMA crossover","Fast EMA crosses the slow EMA."],
 ["Range breakout","Close leaves the previous high–low range."],
 ["Bollinger reversal","Close returns inside two standard deviations."],
 ["RSI recovery","RSI reclaims 30 or drops below 70."],
 ["SMA crossover","Fast average crosses the slow average."],
 ["Momentum","Rate of change crosses zero."],
 ["VWMA trend","Close crosses the volume-weighted average."],
 ["Stochastic turn","Range oscillator returns through 20 or 80."],
 ["Keltner breakout","Price clears the EMA by two average true ranges."],
 ["Trend pullback","Fast average is reclaimed in the direction of the trend."],
 ["MACD crossover","MACD crosses its nine-period signal line."]
] as const;
export const profiles={"India":[9,21],"Forex":[12,26],"Crypto":[14,34]} as const;
export type Setting={chart?:string;symbol?:string;id:string;name:string;rule:number;fast:number;slow:number;hidden:boolean};
export function validSetting(s:unknown):s is Setting{
 const o=s as Setting;
 return !!o&&(o.chart===undefined||typeof o.chart==='string')&&(o.symbol===undefined||typeof o.symbol==='string')&&typeof o.id==="string"&&typeof o.name==="string"&&o.name.length>0&&o.name.length<=60&&typeof o.hidden==="boolean"&&[o.rule,o.fast,o.slow].every(Number.isInteger)&&o.rule>=0&&o.rule<rules.length&&o.fast>=2&&o.fast<o.slow&&o.slow<=200;
}
export type Mark={index:number;side:"up"|"down"};
// Only the prefix through i is read. A forming candle is excluded by the chart.
export function evaluateRule(bars:Candle[],s:Setting,plot?:(i:number,values:number[])=>void):Mark[]{
 if(!validSetting(s))return [];
 const {rule,fast,slow}=s;
 const marks:Mark[]=[];
 let signal=0,fastEMA=0,slowEMA=0,last=NaN,prevLower=NaN,prevUpper=NaN;
 for(let i=0;i<bars.length;i++){
  const bar=bars[i]!,p=bar.close;
  fastEMA=i?fastEMA+(p-fastEMA)*2/(fast+1):p;
  slowEMA=i?slowEMA+(p-slowEMA)*2/(slow+1):p;
  signal+=.2*(fastEMA-slowEMA-signal);
  if(i<slow)continue;
  const prev=bars[i-1]!.close;
  let a=0,b=0,hi=-Infinity,lo=Infinity,volume=0,weight=0,gains=0,loss=0,atr=0,squares=0;
  for(let j=i-slow+1;j<=i;j++){
   const c=bars[j]!,old=bars[j-1]!;
   a+=c.close;squares+=c.close*c.close;
   const edge=rule===1?old:c;
   hi=Math.max(hi,edge.high);lo=Math.min(lo,edge.low);
   if(j>i-fast){
    b+=c.close;
    gains+=Math.max(0,c.close-old.close);loss+=Math.max(0,old.close-c.close);
    atr+=Math.max(c.high,old.close)-Math.min(c.low,old.close);
   }
   if(c.volume!=null&&c.volume>0){volume+=c.volume;weight+=c.volume*c.close}
  }
  const mid=a/slow,sd=Math.sqrt(Math.max(0,squares/slow-mid*mid));
  let up=false,down=false,value=NaN;
  switch(rule){
   case 10:value=fastEMA-slowEMA-signal;break;
   case 0:value=fastEMA-slowEMA;break;
   case 1:value=p>hi?1:p<lo?-1:0;break;
   case 2:{
    const lower=mid-2*sd,upper=mid+2*sd;
    up=prev<prevLower&&p>=lower&&p<mid;
    down=prev>prevUpper&&p<=upper&&p>mid;
    prevLower=lower;prevUpper=upper;break;
   }
   case 3:value=gains+loss?100*gains/(gains+loss):50;up=last<30&&value>=30;down=last>70&&value<=70;break;
   case 4:value=b/fast-mid;break;
   case 5:value=p-bars[i-fast]!.close;break;
   case 6:value=volume?p-weight/volume:NaN;break;
   case 7:value=hi>lo?100*(p-lo)/(hi-lo):50;up=last<20&&value>=20;down=last>80&&value<=80;break;
   case 8:value=p>slowEMA+2*atr/fast?1:p<slowEMA-2*atr/fast?-1:0;break;
   case 9:value=p-fastEMA;up=fastEMA>slowEMA&&last<=0&&value>0;down=fastEMA<slowEMA&&last>=0&&value<0;break;
  }
  if(plot){
   switch(rule){
    case 1:plot(i,[hi,lo]);break;
    case 2:plot(i,[mid+2*sd,mid-2*sd,mid]);break;
    case 3:case 7:plot(i,[value]);break;
    case 4:plot(i,[b/fast,mid]);break;
    case 5:plot(i,[bars[i-fast]!.close]);break;
    case 6:if(volume)plot(i,[weight/volume]);break;
    case 8:plot(i,[slowEMA+2*atr/fast,slowEMA-2*atr/fast,slowEMA]);break;
    default:plot(i,[fastEMA,slowEMA]);
   }
  }
  if(![2,3,7,9].includes(rule)){up=last<=0&&value>0;down=last>=0&&value<0}
  if(up||down)marks.push({index:i,side:up?"up":"down"});
  last=value;
 }
 return marks;
}

export function studyPlot(bars:Candle[],setting:Setting){
 const lines:(number|null)[][]=[];
 const {fast,slow,rule}=setting;
 const labels=[`EMA ${fast} / ${slow}`,`Prior high / low · ${slow}`,`Upper / lower / SMA ${slow}`,`RSI ${fast} · 30 / 70`,`SMA ${fast} / ${slow}`,`Close ${fast} bars ago`,`VWMA ${slow}`,`%K ${slow} · 20 / 80`,`Upper / lower / EMA ${slow}`,`EMA ${fast} / ${slow}`,`EMA ${fast} / ${slow} · MACD 9`];
 const points=evaluateRule(bars,setting,(i,values)=>values.forEach((v,j)=>{
  (lines[j]??=Array(bars.length).fill(null))[i]=v;
 }));
 return {name:setting.name,label:labels[rule],rule,points,lines,oscillator:rule===3||rule===7};
}
