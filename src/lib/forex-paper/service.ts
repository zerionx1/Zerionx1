import "server-only";
import { z } from "zod";
import { currentUser } from "@/lib/supabase/rest";
import { hasPermission } from "@/lib/auth/permissions";
import { adminRest } from "@/lib/supabase/admin-rest";
import { assertNewEntryAllowed } from "@/lib/risk/entry-safety";
import { readPaperUsdInr } from "@/lib/forex-paper/display-rate";
import { ForexResearchClient } from "@/lib/market-data/providers/biquote/research-client";
import { closeFx, createFxLedger, forexPair, markFxLedger, openFx, replayed, requestFingerprint, validateFxQuote, type FxLedger, type FxMark, type FxQuote, type OpenFx } from "./ledger";

const money=z.number().int().safe();
const positive=z.number().finite().positive();
const position=z.object({id:z.string().uuid(),symbol:z.string(),side:z.enum(["buy","sell"]),units:z.number().int().min(1).max(1_000_000),entry:positive,marginPaise:money.positive(),openedAt:positive});
const deal=z.object({id:z.string().uuid(),symbol:z.string(),side:z.enum(["buy","sell"]),units:positive,entry:positive,exit:positive,profitPaise:money,closedAt:positive});
const ledgerSchema=z.object({version:z.literal(2),currency:z.literal("INR"),balancePaise:money,positions:z.array(position).max(20),history:z.array(deal).max(5000),requests:z.record(z.string(),z.string())});
const rowSchema=z.object({owner_id:z.string().uuid(),revision:z.number().int().nonnegative(),ledger:ledgerSchema});
type LedgerRow=z.infer<typeof rowSchema>;
const TABLE="zerion_forex_paper_ledgers";
export function internalForexEnabled(){
  return process.env.BIQUOTE_DISPLAY_ENABLED==="true"&&process.env.ZERION_INTERNAL_FOREX_PAPER_ENABLED==="true"&&process.env.ZERION_INTERNAL_FOREX_STORAGE_VERIFIED==="true";
}
function checkEnabled(){if(!internalForexEnabled())throw new Error("Internal Forex paper ledger disabled");}
async function paperOwner(){const user=await currentUser();if(!hasPermission(user.role,"paper.trade"))throw new Error("Paper trading permission required");return user.id;}
function query(owner:string){return "owner_id=eq."+encodeURIComponent(owner);}
async function load(owner:string):Promise<LedgerRow|null>{
  const rows=await adminRest<unknown[]>(TABLE+"?"+query(owner)+"&select=owner_id,revision,ledger&limit=1");
  if(!rows.length)return null;
  const row=rowSchema.parse(rows[0]);if(row.owner_id!==owner)throw new Error("Account owner mismatch");return row;
}
async function save(row:LedgerRow,next:FxLedger){
  const rows=await adminRest<unknown[]>(TABLE+"?"+query(row.owner_id)+"&revision=eq."+row.revision+"&select=owner_id,revision,ledger",{
    method:"PATCH",body:JSON.stringify({ledger:next,revision:row.revision+1,updated_at:new Date().toISOString()}),
  });
  if(!rows.length)return false;
  const saved=rowSchema.parse(rows[0]);if(saved.owner_id!==row.owner_id||saved.revision!==row.revision+1)throw new Error("Paper ledger write not confirmed");return true;
}
async function fetchMarks(symbols:readonly string[]){
  const client=new ForexResearchClient(),pending=new Map<string,Promise<FxQuote>>();
  function quote(symbol:string){
    let cached=pending.get(symbol);
    if(!cached){
      cached=client.quote(symbol).then(t=>{
        if(typeof t.bid!=="number"||typeof t.ask!=="number")throw new Error("Bid and ask unavailable");
        return validateFxQuote({symbol,bid:t.bid,ask:t.ask,eventTime:t.eventTime,quality:t.quality,executable:false},symbol,Date.now());
      });
      pending.set(symbol,cached);
    }
    return cached;
  }
  async function usdInrQuote(){try{return await quote("USDINR");}catch{try{return await quote("INRUSD");}catch{return null;}}}
  const rows=await Promise.all([...new Set(symbols)].map(async symbol=>{
    try{
      const {base,quote:currency}=forexPair(symbol),pair=await quote(symbol);
      let quoteUsd:FxQuote|null=null;
      if(currency!=="INR"&&base!=="INR"&&currency!=="USD"&&base!=="USD"){
        try{quoteUsd=await quote(currency+"USD");}
        catch{quoteUsd=await quote("USD"+currency);}
      }
      const usdInr=currency==="INR"||base==="INR"?null:await usdInrQuote();
      return [symbol,{pair,quoteUsd,usdInr}] as const;
    }catch{return null;}
  }));
  const marks=new Map<string,FxMark>();for(const row of rows)if(row)marks.set(row[0],row[1]);return marks;
}
export async function createInternalForexAccount(balance:number){
  checkEnabled();const owner=await paperOwner();await assertNewEntryAllowed("paper");
  const ledger=createFxLedger(balance);
  if(await load(owner))throw new Error("Internal account already exists");
  try{
    const rows=await adminRest<unknown[]>(TABLE,{method:"POST",body:JSON.stringify({owner_id:owner,ledger})});
    if(!rows.length||rowSchema.parse(rows[0]).owner_id!==owner)throw new Error("Creation not confirmed");
  }catch(error){const existing=await load(owner);if(!existing||existing.ledger.balancePaise!==ledger.balancePaise)throw error;}
}
export async function readInternalForexAccount(){
  checkEnabled();const {id:owner}=await currentUser();const row=await load(owner);
  if(!row)return {state:"missing" as const};
  const marks=await fetchMarks(row.ledger.positions.map(p=>p.symbol));
  const summary=markFxLedger(row.ledger,marks,Date.now());
  const inr=(v:number|null)=>v===null?null:v/100;
  const rate=await readPaperUsdInr();
  return {state:"ready" as const,account:{currency:"INR",usdInr:rate,balance:row.ledger.balancePaise/100,equity:inr(summary.equityPaise),freeMargin:inr(summary.freeMarginPaise),margin:summary.marginPaise/100},
    positions:summary.positions.map(p=>({id:p.id,symbol:p.symbol,side:p.side,units:p.units,openPrice:p.entry,currentPrice:p.exit,profit:inr(p.profitPaise)})),
    history:row.ledger.history.slice(-30).reverse().map(p=>({...p,profit:p.profitPaise/100}))};
}
export async function placeInternalForexOrder(input:OpenFx){
  checkEnabled();const owner=await paperOwner(),symbol=forexPair(input.symbol).symbol;
  const fingerprint=requestFingerprint(input);
  for(let attempt=0;attempt<3;attempt++){
    const row=await load(owner);if(!row)throw new Error("Create an internal account first");
    if(replayed(row.ledger,input.requestId,fingerprint))return;
    await assertNewEntryAllowed("paper");
    const catalog=await new ForexResearchClient().symbols();
    if(!catalog.some(item=>item.type==="Forex"&&item.symbol===symbol))throw new Error("Provider has not confirmed the currency pair");
    const marks=await fetchMarks([...row.ledger.positions.map(p=>p.symbol),symbol]);
    const next=openFx(row.ledger,{...input,symbol},marks,Date.now());
    if(await save(row,next))return;
  }
  throw new Error("Concurrent paper request; review account before retrying");
}
export async function closeInternalForexOrder(requestId:string,positionId:string){
  checkEnabled();const owner=await paperOwner(),fingerprint=requestFingerprint(positionId);
  for(let attempt=0;attempt<3;attempt++){
    const row=await load(owner);if(!row)throw new Error("Internal account unavailable");
    if(replayed(row.ledger,requestId,fingerprint))return;
    const position=row.ledger.positions.find(p=>p.id===positionId);if(!position)throw new Error("Position is no longer open");
    const mark=(await fetchMarks([position.symbol])).get(position.symbol);if(!mark)throw new Error("Fresh quote unavailable");
    const next=closeFx(row.ledger,requestId,positionId,mark,Date.now());
    if(await save(row,next))return;
  }
  throw new Error("Concurrent paper request; review account before retrying");
}
