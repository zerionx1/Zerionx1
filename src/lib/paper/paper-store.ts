import "server-only";
import { adminRest } from "@/lib/supabase/admin-rest";
import type { PaperAccount, PaperOrder, PaperPosition } from "@/types/paper-trading";
import { currentUser, insert, select } from "@/lib/supabase/rest";
type Row=Record<string,unknown>;const n=(v:unknown)=>Number(v??0);
function accountFrom(r:Row):PaperAccount{return{id:String(r.id),userId:String(r.owner_id),name:String(r.name),currency:String(r.currency),startingBalance:n(r.starting_balance),cashBalance:n(r.cash_balance),equity:n(r.equity),buyingPower:n(r.buying_power),dailyPnl:n(r.daily_pnl),dailyPnlDay:String(r.daily_pnl_day??""),totalPnl:n(r.total_pnl),createdAt:String(r.created_at),updatedAt:String(r.updated_at),resetAt:r.reset_at?String(r.reset_at):undefined}}
function positionFrom(r:Row):PaperPosition{return{id:String(r.id),accountId:String(r.account_id),instrumentId:r.instrument_id?String(r.instrument_id):undefined,symbol:String(r.symbol),market:r.market as PaperPosition["market"],quantity:n(r.quantity),averagePrice:n(r.average_price),markPrice:n(r.mark_price),unrealizedPnl:n(r.unrealized_pnl),realizedPnl:n(r.realized_pnl),openedAt:String(r.opened_at),updatedAt:String(r.updated_at),stopLoss:r.stop_loss==null?undefined:n(r.stop_loss),targetPrice:r.target_price==null?undefined:n(r.target_price)}}
export const paperStore={
 // Display only: existing ledger balances can be read without the trading-day mutation RPC.
 // Trading operations still call getAccount and fail closed if daily state is not verified.
 async getDashboardSnapshot(){
  const user=await currentUser();const rows=await select("paper_accounts",`owner_id=eq.${user.id}&limit=1`);
  if(!rows[0])return this.getAccount();const row=rows[0];
  if(String(row.owner_id)!==user.id||typeof row.currency!=="string"||!row.currency||["equity","cash_balance","buying_power","total_pnl"].some(key=>row[key]===null||row[key]===undefined||!Number.isFinite(Number(row[key]))))throw new Error("Paper account snapshot unavailable");
  return accountFrom(row);
 },
 async getAccount(){
  const user=await currentUser();
  let rows=await select("paper_accounts",`owner_id=eq.${user.id}&limit=1`);
  if(!rows[0])rows=await insert<Row>("paper_accounts",{owner_id:user.id});
  const account=rows[0];if(!account||String(account.owner_id)!==user.id)throw new Error("Paper account unavailable");
  if(account.daily_pnl_day===new Date().toISOString().slice(0,10))return accountFrom(account);
  const refreshed=await adminRest<Row[]>("rpc/refresh_paper_trading_day",{method:"POST",body:JSON.stringify({p_owner_id:user.id,p_account_id:account.id})});
  if(!refreshed[0]||String(refreshed[0].owner_id)!==user.id)throw new Error("Unable to verify trading day");
  return accountFrom(refreshed[0]);
 },
 async setStartingBalance(amount:number){return this.changeCapital(amount,false)},
 async resetAccount(amount?:number){return this.changeCapital(amount,true)},
 async changeCapital(amount:number|undefined,clearHistory:boolean){
  const user=await currentUser(),account=await this.getAccount();
  if(!account.updatedAt||account.userId!==user.id)throw new Error("Paper account unavailable");
  await adminRest("rpc/reset_paper_ledger",{method:"POST",body:JSON.stringify({p_owner_id:user.id,p_account_id:account.id,p_capital:amount??null,p_clear_history:clearHistory,p_expected_updated_at:account.updatedAt})});
  return this.getAccount();
 },
 async getOrderByClientId(clientOrderId:string){
  const user=await currentUser();
  const row=(await select("paper_orders",`owner_id=eq.${user.id}&client_order_id=eq.${encodeURIComponent(clientOrderId)}&limit=1`))[0];
  return row?row.order_data as PaperOrder:undefined;
 },
 async hasUsedOrderReference(clientOrderId:string){
  const user=await currentUser();
  const rows=await adminRest<Row[]>(`paper_used_order_refs?owner_id=eq.${encodeURIComponent(user.id)}&client_order_id=eq.${encodeURIComponent(clientOrderId)}&select=client_order_id&limit=1`);
  return rows.length>0;
 },
 async listOrders(){const user=await currentUser();const rows=await select("paper_orders",`owner_id=eq.${user.id}&order=created_at.desc`);return rows.map(r=>r.order_data as PaperOrder)},
 async listPositions(){const user=await currentUser();const rows=await select("paper_positions",`owner_id=eq.${user.id}&order=opened_at.desc`);return rows.map(positionFrom)},
 async getPosition(id:string){const user=await currentUser();const row=(await select("paper_positions",`owner_id=eq.${user.id}&id=eq.${encodeURIComponent(id)}&limit=1`))[0];return row?positionFrom(row):undefined},
 async addOrder(order:PaperOrder){if(order.status==="filled")throw new Error("Filled orders require atomic ledger recording");const user=await currentUser();await insert("paper_orders",{id:order.id,owner_id:user.id,account_id:order.accountId,client_order_id:order.clientOrderId,status:order.status,order_data:order,created_at:order.createdAt,updated_at:order.updatedAt});return order},
 async syncEquity(){return this.markPositions([])},
 async markPositions(marked:{id:string;instrumentId:string;price:number;observedAt:string;expectedUpdatedAt:string}[]){
  const user=await currentUser(),account=await this.getAccount();
  if(account.userId!==user.id)throw new Error("Paper account unavailable");
  const rows=await adminRest<{equity:number;unrealized:number}[]>("rpc/mark_paper_ledger",{method:"POST",body:JSON.stringify({p_owner_id:user.id,p_account_id:account.id,p_marks:marked})});
  if(!rows[0])throw new Error("Unable to verify equity");
  return {equity:n(rows[0].equity),unrealized:n(rows[0].unrealized)};
 },
 async applyFill(order:PaperOrder,fillPrice:number,fees=0,expectedAccount?:PaperAccount){
  const user=await currentUser();
  if(!expectedAccount?.updatedAt||expectedAccount.id!==order.accountId||expectedAccount.userId!==user.id||order.averageFillPrice!==fillPrice)throw new Error("Paper account state could not be verified");
  await adminRest("rpc/record_paper_fill",{method:"POST",body:JSON.stringify({p_owner_id:user.id,p_order:order,p_fees:fees,p_expected_updated_at:expectedAccount.updatedAt})});
 },
 async closePosition(positionId:string,forcedExitPrice?:number,reason:"manual"|"stop-loss"|"target"="manual"){
  const user=await currentUser(),position=await this.getPosition(positionId);
  if(!position||!position.quantity||!forcedExitPrice||!Number.isFinite(forcedExitPrice)||forcedExitPrice<=0)throw new Error("Paper position or price unavailable");
  const rows=await adminRest<Row[]>("rpc/settle_paper_position",{method:"POST",body:JSON.stringify({p_position_id:positionId,p_exit_price:forcedExitPrice,p_reason:reason})});
  const result=rows[0];if(result?.settled!==true||result.owner_id!==user.id)throw new Error("Paper position already closed");
  const realizedDelta=n(result.realized_pnl);
  return {...position,quantity:0,markPrice:forcedExitPrice,unrealizedPnl:0,realizedPnl:position.realizedPnl+realizedDelta,exitPrice:forcedExitPrice,realizedDelta};
 }
};
