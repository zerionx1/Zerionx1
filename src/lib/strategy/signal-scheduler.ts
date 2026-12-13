import "server-only";
import {adminRest,adminSelect} from "@/lib/supabase/admin-rest";
import {getCoinDcxCandles} from "@/lib/brokers/coindcx-core";
import {compilePreviewGraph,evaluatePreviewGraph} from "./strict-preview-graph";
import {strategySnapshotChecksum} from "./versioned-snapshot";
import {previewPair,completedPreviewCandles} from "./signal-preview-input";
import type {StrategyDefinition} from "@/types/strategy";
type Row=Record<string,unknown>;
type Claim={deployment:Row;token:string};
export async function runScheduledSignal(ownerId?:string,deploymentId?:string){
 const jobs=await adminRest<Claim[]>("rpc/claim_strategy_signal",{method:"POST",body:JSON.stringify({p_owner_id:ownerId??null,p_deployment_id:deploymentId??null})});
 const claim=jobs[0];if(!claim)return {claimed:false,recorded:false};
 const d=claim.deployment,owner=String(d.owner_id),id=String(d.id);
 let state="unavailable",revision:string|null=null,candleAt:string|null=null,signal:string|null=null,price:number|null=null,version:number|null=null,checksum:string|null=null,snapshot:StrategyDefinition|null=null;
 try{
  const paused=(await adminSelect("trading_kill_switches",`owner_id=eq.${encodeURIComponent(owner)}&enabled=eq.true&select=owner_id&limit=1`)).length>0;
  const strategy=(await adminSelect("strategies",`owner_id=eq.${encodeURIComponent(owner)}&id=eq.${encodeURIComponent(String(d.strategy_id))}&limit=1`))[0];
  const definition=strategy?.definition as StrategyDefinition|undefined;
  const pair=previewPair(String(d.market),String(d.symbol));
  if(paused)state="paused";
  else if(!definition||!pair||d.instrument_id!=="coindcx:"+pair||!["paper-ready","validated"].includes(String(strategy?.status))||!Array.isArray(definition.nodes)||!Array.isArray(definition.markets)||!definition.markets.includes("crypto")||!["1m","5m","15m","30m","1h","4h"].includes(definition.timeframe))state="unsupported";
  else{
   revision=String(strategy!.updated_at);version=Number(strategy!.version);snapshot=definition;
   let graph:ReturnType<typeof compilePreviewGraph>|null=null;
   try{graph=compilePreviewGraph(definition,String(d.instrument_id));checksum=strategySnapshotChecksum(version,definition);}catch{state="unsupported";}
   if(graph&&checksum){
   const raw=await getCoinDcxCandles(pair,definition.timeframe,250,AbortSignal.timeout(12000));
   const rows=completedPreviewCandles(raw.map(r=>({time:new Date(Number(r.time)).toISOString(),open:Number(r.open),high:Number(r.high),low:Number(r.low),close:Number(r.close),volume:Number(r.volume)})),definition.timeframe);
   if(rows.length){const result=evaluatePreviewGraph(graph,rows);candleAt=rows.at(-1)!.time;signal=result.signal;price=result.price;state="evaluated";}
   }
  }
 }catch{state="unavailable";}
 const recorded=await adminRest<boolean>("rpc/finish_versioned_strategy_signal",{method:"POST",body:JSON.stringify({p_deployment_id:id,p_owner_id:owner,p_token:claim.token,p_strategy_revision:revision,p_strategy_version:version,p_definition:snapshot,p_checksum:checksum,p_candle_at:candleAt,p_signal:signal,p_price:price,p_state:state})});
 return {claimed:true,recorded:recorded===true,previewOnly:true};
}
