export type SpotBar={open:number;high:number;low:number;close:number;volume:number;time:number};
export function spotInterval(interval:string){
 const frames:Record<string,[string,number,number]>={
  "3m":["1m",3,60000],"5m":["1m",5,60000],"30m":["15m",2,900000],
  "4h":["1h",4,3600000],"1w":["1d",7,86400000]
 };
 const [source,count,step]=frames[interval]??[interval,1,0];
 return {source,count,step,offset:interval==="1w"?4*86400000:0};
}
// CoinDCX returns newest first. Preserve that contract for charts and scanners.
export function spotBars(rows:SpotBar[],interval:string,now=Date.now()){
 const {count,step,offset}=spotInterval(interval);
 if(count===1)return rows;
 const size=count*step;
 const groups=new Map<number,Map<number,SpotBar>>();
 for(const row of rows){
  const time=Number(row.time);
  if(!Number.isFinite(time)||time>now||time%step!==0)continue;
  const start=Math.floor((time-offset)/size)*size+offset;
  const group=groups.get(start)??new Map<number,SpotBar>();
  group.set(time,row);groups.set(start,group);
 }
 const result:SpotBar[]=[];
 for(const [time,group] of groups){
  const bars=Array.from(group.values()).sort((a,b)=>a.time-b.time);
  const required=Math.min(count,Math.floor((now-time)/step)+1);
  if(bars.length!==required||!group.has(time))continue;
  result.push({time,open:Number(bars[0]!.open),close:Number(bars.at(-1)!.close),
   high:Math.max(...bars.map(b=>Number(b.high))),low:Math.min(...bars.map(b=>Number(b.low))),
   volume:bars.reduce((sum,b)=>sum+Number(b.volume),0)});
 }
 return result.sort((a,b)=>b.time-a.time);
}
