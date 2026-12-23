import "server-only";
import { currentUser, insert, select, update } from "@/lib/supabase/rest";
import { openBrokerSecret, sealBrokerSecret } from "@/lib/brokers/token-vault";
import { assertNewEntryAllowed } from "@/lib/risk/entry-safety";
import { BiquoteDemoClient, DemoProviderError, demoKey, demoSymbol, validateDemoOrder, type DemoOrder } from "./demo-client";
import { ForexResearchClient } from "./research-client";

type Row=Record<string,unknown>;
const KEY="biquote-paper";
const client=new BiquoteDemoClient();
export function forexResearchEnabled(){return process.env.BIQUOTE_DISPLAY_ENABLED==="true";}
export function forexDemoEnabled(){return forexResearchEnabled()&&process.env.BIQUOTE_PAPER_ENABLED==="true"&&process.env.BIQUOTE_PRIVATE_STORAGE_VERIFIED==="true";}
function checkEnabled(){if(!forexDemoEnabled())throw new Error("Indicative Forex sandbox is disabled");}
function metadata(row:Row){return (row.metadata??{}) as Row;}
function filter(owner:string){return "owner_id=eq."+encodeURIComponent(owner)+"&broker_key=eq."+KEY;}
async function rowFor(owner:string){return (await select("broker_connections",filter(owner)+"&limit=1"))[0];}
type Secret={ownerId:string;accountId:string;accountKey:string};
function secret(row:Row,owner:string):Secret{
  if(row.status!=="connected")throw new Error("Virtual account is not ready");
  const value=openBrokerSecret<Secret>(String(metadata(row).token_envelope??""));
  if(value.ownerId!==owner||!demoKey(value.accountKey)||typeof value.accountId!=="string"||value.accountId!==row.external_account_id)throw new Error("Virtual account ownership cannot be verified");
  return value;
}
function safeAccount(r:Row){return {currency:"USD",balance:Number(r.balance),equity:Number(r.equity),margin:Number(r.margin),freeMargin:Number(r.freeMargin),leverage:Number(r.leverage)};}
function safePosition(r:Row){return {id:Number(r.id),symbol:String(r.symbol??""),side:String(r.side??""),volume:Number(r.volume),openPrice:Number(r.openPrice),currentPrice:Number(r.currentPrice),profit:Number(r.profit),stopLoss:r.stopLoss==null?null:Number(r.stopLoss),takeProfit:r.takeProfit==null?null:Number(r.takeProfit)};}
function safeDeal(r:Row){return {id:Number(r.id),symbol:String(r.symbol??""),reason:String(r.reason??""),profit:Number(r.profit),closePrice:Number(r.closePrice)};}
export async function readForexDemo(){
  checkEnabled();const {id:owner}=await currentUser();const row=await rowFor(owner);
  if(!row)return {state:"missing" as const};
  if(row.status!=="connected")return {state:"pending" as const};
  const s=secret(row,owner);
  const [account,positions,history]=await Promise.all([client.account(s.accountKey),client.positions(s.accountKey),client.history(s.accountKey)]);
  if(account.id!==s.accountId||account.currency!=="USD")throw new Error("Virtual account mismatch");
  return {state:"ready" as const,locked:Boolean(metadata(row).active_request),account:safeAccount(account),positions:positions.map(safePosition),history:history.map(safeDeal)};
}
export async function createForexDemo(balance:number,leverage:number){
  checkEnabled();const {id:owner}=await currentUser();
  if(!Number.isFinite(balance)||balance<100||balance>10_000_000||!Number.isInteger(leverage)||leverage<1||leverage>1000)throw new Error("Invalid virtual account settings");
  await assertNewEntryAllowed("paper");
  // Validate encryption configuration before creating any third-party account.
  sealBrokerSecret({ownerId:owner});
  if(await rowFor(owner))throw new Error("A virtual account or creation request already exists");
  const rows=await insert<Row>("broker_connections",{owner_id:owner,broker_key:KEY,display_name:"Forex USD sandbox (paper only)",status:"authorizing",metadata:{provider:KEY,auth_mode:"virtual-only"}});
  if(!rows[0]?.id)throw new Error("Virtual account request could not be reserved");
  // A unique owner/broker row is reserved before the non-idempotent provider call.
  // Unknown outcomes are intentionally not retried automatically.
  const created=await client.create(balance,leverage);
  const saved=await update<Row>("broker_connections",filter(owner)+"&status=eq.authorizing",{status:"connected",external_account_id:created.accountId,metadata:{provider:KEY,auth_mode:"virtual-only",token_envelope:sealBrokerSecret({ownerId:owner,...created}),request_ids:[]},updated_at:new Date().toISOString()});
  if(!saved.length)throw new Error("Virtual account creation requires reconciliation");
}
async function reserve(owner:string,row:Row,requestId:string){
  if(!/^[0-9a-f-]{36}$/i.test(requestId))throw new Error("Invalid request reference");
  const m=metadata(row), ids=Array.isArray(m.request_ids)?m.request_ids.filter(x=>typeof x==="string") as string[]:[];
  if(m.active_request||ids.includes(requestId)||ids.length>=5000)throw new Error("Review the existing virtual account request");
  const next={...m,request_ids:[...ids,requestId],active_request:requestId};
  const rows=await update<Row>("broker_connections",filter(owner)+"&status=eq.connected&updated_at=eq."+encodeURIComponent(String(row.updated_at)),{metadata:next,updated_at:new Date().toISOString()});
  if(!rows[0])throw new Error("Another virtual account request was processed");
  return rows[0];
}
async function release(owner:string,row:Row,requestId:string){
  const m=metadata(row);
  if(m.active_request!==requestId)throw new Error("Virtual account request changed");
  const next={...m,active_request:null};
  const rows=await update<Row>("broker_connections",filter(owner)+"&status=eq.connected&updated_at=eq."+encodeURIComponent(String(row.updated_at)),{metadata:next,updated_at:new Date().toISOString()});
  if(!rows.length)throw new Error("Review the virtual account before retrying");
}
async function mutate(requestId:string,prepare:(s:Secret)=>Promise<()=>Promise<void>>){
  const {id:owner}=await currentUser(), row=await rowFor(owner);
  if(!row)throw new Error("Create a virtual account first");
  const s=secret(row,owner);
  const account=await client.account(s.accountKey);
  if(account.id!==s.accountId||account.currency!=="USD")throw new Error("Virtual account mismatch");
  // All read-only preflight checks run before reserving a non-idempotent mutation.
  const action=await prepare(s);
  const claimed=await reserve(owner,row,requestId);
  try{await action();}
  catch(error){
    // Only documented definitive 4xx rejections are safe to release.
    // Timeout, malformed response and server failures retain the lock to avoid duplicate orders.
    if(error instanceof DemoProviderError&&[400,401,403,404,409,422,429].includes(error.status))await release(owner,claimed,requestId);
    throw error;
  }
  await release(owner,claimed,requestId);
}
export async function placeForexDemo(requestId:string,order:DemoOrder){
  checkEnabled();await assertNewEntryAllowed("paper");
  const symbol=demoSymbol(order.symbol);
  await mutate(requestId,async s=>{
    const [quote,contract]=await Promise.all([new ForexResearchClient().quote(symbol),client.instrument(symbol,s.accountKey)]);
    validateDemoOrder({...order,symbol},quote,contract);
    return async()=>{
      const result=await client.order(s.accountKey,{...order,symbol},requestId);
      if(!result.position)throw new Error("Demo order result not confirmed");
    };
  });
}
export async function closeForexDemo(requestId:string,positionId:number){
  checkEnabled();
  if(!Number.isSafeInteger(positionId)||positionId<=0)throw new Error("Invalid position");
  await mutate(requestId,async s=>{
    const positions=await client.positions(s.accountKey);
    if(!positions.some(p=>Number(p.id)===positionId))throw new DemoProviderError(404);
    return async()=>{
      const result=await client.close(s.accountKey,positionId);
      if(!Array.isArray(result.deals)||!result.deals.length)throw new Error("Virtual close unconfirmed");
    };
  });
}
