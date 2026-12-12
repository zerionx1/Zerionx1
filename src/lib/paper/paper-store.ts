import "server-only";
import { adminRest } from "@/lib/supabase/admin-rest";
import type { PaperAccount, PaperOrder, PaperPosition } from "@/types/paper-trading";
import { currentUser, insert, remove, select, update } from "@/lib/supabase/rest";
type Row=Record<string,unknown>;const n=(v:unknown)=>Number(v??0);
function accountFrom(r:Row):PaperAccount{return{id:String(r.id),userId:String(r.owner_id),name:String(r.name),currency:String(r.currency),startingBalance:n(r.starting_balance),cashBalance:n(r.cash_balance),equity:n(r.equity),buyingPower:n(r.buying_power),dailyPnl:n(r.daily_pnl),totalPnl:n(r.total_pnl),createdAt:String(r.created_at),updatedAt:String(r.updated_at),resetAt:r.reset_at?String(r.reset_at):undefined}}
function positionFrom(r:Row):PaperPosition{return{id:String(r.id),accountId:String(r.account_id),instrumentId:r.instrument_id?String(r.instrument_id):undefined,symbol:String(r.symbol),market:r.market as PaperPosition["market"],quantity:n(r.quantity),averagePrice:n(r.average_price),markPrice:n(r.mark_price),unrealizedPnl:n(r.unrealized_pnl),realizedPnl:n(r.realized_pnl),openedAt:String(r.opened_at),stopLoss:r.stop_loss==null?undefined:n(r.stop_loss),targetPrice:r.target_price==null?undefined:n(r.target_price)}}
export const paperStore={
 async getAccount(){const user=await currentUser();let rows=await select("paper_accounts",`owner_id=eq.${user.id}&limit=1`);if(!rows[0])rows=await insert<Row>("paper_accounts",{owner_id:user.id});return accountFrom(rows[0]!)},
 async setStartingBalance(amount:number){const user=await currentUser();const account=await this.getAccount();const open=(await this.listPositions()).some(p=>p.quantity!==0);if(open)throw new Error("Close all paper positions before changing starting capital");await update("paper_accounts",`owner_id=eq.${user.id}&id=eq.${account.id}`,{starting_balance:amount,cash_balance:amount,equity:amount,buying_power:amount,daily_pnl:0,total_pnl:0,reset_at:new Date().toISOString(),updated_at:new Date().toISOString()});return this.getAccount()},
 async resetAccount(amount?:number){const user=await currentUser();const account=await this.getAccount();const capital=amount&&amount>0?amount:account.startingBalance;await remove("paper_trade_closures",`owner_id=eq.${user.id}&account_id=eq.${account.id}`);await remove("paper_orders",`owner_id=eq.${user.id}&account_id=eq.${account.id}`);await remove("paper_positions",`owner_id=eq.${user.id}&account_id=eq.${account.id}`);await update("paper_accounts",`owner_id=eq.${user.id}&id=eq.${account.id}`,{starting_balance:capital,cash_balance:capital,equity:capital,buying_power:capital,daily_pnl:0,total_pnl:0,reset_at:new Date().toISOString(),updated_at:new Date().toISOString()});return this.getAccount()},
 async listOrders(){const user=await currentUser();const rows=await select("paper_orders",`owner_id=eq.${user.id}&order=created_at.desc`);return rows.map(r=>r.order_data as PaperOrder)},
 async listPositions(){const user=await currentUser();const rows=await select("paper_positions",`owner_id=eq.${user.id}&order=opened_at.desc`);return rows.map(positionFrom)},
 async getPosition(id:string){const user=await currentUser();const row=(await select("paper_positions",`owner_id=eq.${user.id}&id=eq.${encodeURIComponent(id)}&limit=1`))[0];return row?positionFrom(row):undefined},
 async addOrder(order:PaperOrder){if(order.status==="filled")throw new Error("Filled orders require atomic ledger recording");const user=await currentUser();await insert("paper_orders",{id:order.id,owner_id:user.id,account_id:order.accountId,client_order_id:order.clientOrderId,status:order.status,order_data:order,created_at:order.createdAt,updated_at:order.updatedAt});return order},
 async syncEquity(){const user=await currentUser();const account=await this.getAccount();const positions=await this.listPositions();const marketValue=positions.reduce((sum,p)=>sum+p.quantity*p.markPrice,0),unrealized=positions.reduce((sum,p)=>sum+p.unrealizedPnl,0),equity=account.cashBalance+marketValue;if(account.updatedAt&&(equity!==account.equity||Math.max(0,account.cashBalance)!==account.buyingPower))await update("paper_accounts",`owner_id=eq.${user.id}&id=eq.${account.id}&updated_at=eq.${encodeURIComponent(account.updatedAt)}`,{equity,buying_power:Math.max(0,account.cashBalance),updated_at:new Date().toISOString()});return{equity,unrealized}},
 async markPositions(marked:PaperPosition[]){const user=await currentUser();for(const p of marked)await update("paper_positions",`owner_id=eq.${user.id}&id=eq.${encodeURIComponent(p.id)}&quantity=eq.${p.quantity}&average_price=eq.${p.averagePrice}`,{mark_price:p.markPrice,unrealized_pnl:p.unrealizedPnl,updated_at:new Date().toISOString()}).catch(()=>{});return this.syncEquity()},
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
