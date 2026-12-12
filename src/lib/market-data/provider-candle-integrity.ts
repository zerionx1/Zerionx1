import type { Candle } from "@/types/market";
export function normalizeProviderCandles(rows: Candle[]): Candle[] {
  const unique = new Map<number,Candle>();
  for(const row of rows){
    const time=Date.parse(row.time);
    if(!Number.isFinite(time)||time>Date.now()+60_000)continue;
    if(![row.open,row.high,row.low,row.close].every(p=>Number.isFinite(p)&&p>0))continue;
    if(row.high<Math.max(row.open,row.close,row.low)||row.low>Math.min(row.open,row.close,row.high))continue;
    unique.set(time,{...row,time:new Date(time).toISOString(),volume:typeof row.volume==="number"&&Number.isFinite(row.volume)&&row.volume>=0?row.volume:undefined});
  }
  return [...unique.entries()].sort((a,b)=>a[0]-b[0]).map(([,row])=>row);
}
