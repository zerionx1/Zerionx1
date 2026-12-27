import { executableQuote } from "@/lib/market-data/executable-quote";
import "server-only";
import { paperEntryGuard } from "@/lib/risk/paper-entry-guard";
import {manualLevels} from "@/lib/risk/manual-review";
import {verifiedCoinIp} from "@/lib/brokers/coindcx-egress";
import { enforceRiskControls,getRiskControls } from "@/lib/risk/trading-risk-controls";
import { EntryBlockedError,assertManualEntryAllowed } from "@/lib/risk/entry-safety";

import { getConnectedBrokerConnection, getConnectedMt5Credentials } from "@/lib/brokers/connection-store";
import { getConnectedCoinDcxCredentials } from "@/lib/brokers/coindcx-client";
import { coinDcxAuthRequest } from "@/lib/brokers/coindcx-core";
import { mt5BridgeClient } from "@/lib/brokers/mt5-bridge-client";
import { upstoxClient } from "@/lib/brokers/upstox-client";
import { paperStore } from "@/lib/paper/paper-store";
import { executePaperOrder } from "@/lib/paper/paper-engine";
import { createClientOrderId } from "@/lib/paper/order-id";
import { quoteStore } from "@/lib/market/quote-store";
import type { MarketKind } from "@/types/market";
import type { PaperOrder } from "@/types/paper-trading";

type Row = Record<string, unknown>;

export type ManualTradePlan = {
  instrumentId: string;
  symbol: string;
  market: MarketKind;
  side: "buy" | "sell";
  quantity: number;
  entry: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  autoTrailing?: boolean;
  riskOverrideConfirmed?: boolean;
  strategy?: string;
};

export class ManualRiskConfirmationRequiredError extends Error {
  readonly code = "RISK_CONFIRMATION_REQUIRED";
  constructor(readonly details: Record<string, unknown>) {
    super("This paper order exceeds Zerion's default notional guard. Confirm once to continue with your chosen quantity.");
    this.name = "ManualRiskConfirmationRequiredError";
  }
}

const positive = (value: unknown): value is number => Number.isFinite(Number(value)) && Number(value) > 0;
const baseSymbol = (value: string) => value.toUpperCase().replaceAll("/", "").replaceAll("-", "").replaceAll(" ", "");

function paperMarket(market: MarketKind): MarketKind {
  return market;
}

async function executePaper(plan: ManualTradePlan) {
  const account = await paperStore.getAccount();
  const native=await quoteStore.get(plan.instrumentId).catch(()=>null);
  if (!executableQuote(native,plan.instrumentId)) throw new EntryBlockedError("No fresh quote. Try again when trading resumes.");
  const [controls,positions,orders]=await Promise.all([getRiskControls("paper"),paperStore.listPositions(),paperStore.listOrders()]);
  let paperRate=1;
  const currency=plan.instrumentId.startsWith("forex:")?plan.instrumentId.slice(9,12).toUpperCase():null;
  const conversion=currency&&currency!=="INR"&&/^[A-Z]{3}$/.test(currency)?"forex:"+currency+"INR":
    /^coindcx(?:-futures)?:.+_USDT$/i.test(plan.instrumentId)?"coindcx:B-USDT_INR":null;
  if(account.currency==="INR"&&conversion){
    const held=positions.find(p=>p.instrumentId===plan.instrumentId && p.quantity!==0);
    if(held&&held.paperRate&&held.paperRate>0)paperRate=held.paperRate;
    else {
      const fx=await quoteStore.get(conversion).catch(()=>null);
      if(!executableQuote(fx,conversion))throw new EntryBlockedError((currency??"USDT")+"/INR is unavailable. Try again when its price updates.");
      paperRate=fx.price;
    }
  }
  const quote={...native,price:native.price*paperRate};
  const stopLoss=plan.stopLoss==null?undefined:plan.stopLoss*paperRate;
  const target=plan.takeProfit==null?undefined:plan.takeProfit*paperRate;
  const blocked=paperEntryGuard({manualChart:true,paperRate,account,positions,orders,quote,controls,side:plan.side,quantity:plan.quantity,stopLoss,target});
  if(blocked)throw new EntryBlockedError(blocked);
  const now = new Date().toISOString();
  const order: PaperOrder = {
    manualChart:true,paperRate,
    id: crypto.randomUUID(),
    accountId: account.id,
    instrumentId: plan.instrumentId,
    symbol: quote.symbol,
    market: paperMarket(plan.market),
    side: plan.side,
    type: "market",
    quantity: plan.quantity,
    ...(stopLoss ? {stopLoss} : {}),
    ...(target ? {targetPrice:target} : {}),
    filledQuantity: 0,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    clientOrderId: createClientOrderId(),
  };
  const result = executePaperOrder({ account, quote, order, riskOverrideConfirmed: Boolean(plan.riskOverrideConfirmed) });
  if (!result.accepted && result.reason === "risk_confirmation_required" && result.guard) {
    throw new ManualRiskConfirmationRequiredError({ ...result.guard, quantity: plan.quantity, symbol: plan.symbol });
  }
  if (!result.accepted || !result.order.averageFillPrice) {await paperStore.addOrder(result.order);throw new EntryBlockedError(result.order.rejectionReason ?? result.reason ?? "Paper order rejected");}
  try {
    await paperStore.applyFill(result.order, result.order.averageFillPrice, result.fees,account);
  } catch(error){
    const reason=error instanceof Error?error.message:"";
    if(reason.includes("Paper risk budget exceeded"))throw new EntryBlockedError("Risk including fees exceeds your limit. Reduce the quantity.");
    if(reason.includes("Insufficient paper buying power"))throw new EntryBlockedError("Insufficient paper balance. Reduce your quantity.");
    if(reason.includes("Paper account changed"))throw new EntryBlockedError("Balance updated before the fill. Review your quantity and submit again.");
    if(reason.includes("Invalid paper stop")||reason.includes("Invalid paper target"))throw new EntryBlockedError("The price moved past your stop or target. Check your levels.");
    throw error;
  }
  return { broker: "paper", executed: true, order: result.order, quantity: plan.quantity, stopLoss: plan.stopLoss ?? null, takeProfit: plan.takeProfit ?? null };
}

async function upstoxRequest(url: string, token: string, payload: Row) {
  const response = await fetch(url, {
    method: "POST", cache: "no-store",
    headers: { Accept: "application/json", Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({})) as Row;
  if (!response.ok) {
    if(response.status===401)throw new EntryBlockedError("Reconnect your Upstox account.");
    if(response.status===403||response.status===400)throw new EntryBlockedError("Upstox declined this request. Check registered IP, lot size and price increments.");
    throw new Error("Upstox status unavailable");
  }
  if(body.status!=="success"||!body.data)throw new Error("Broker acknowledgement unavailable");
  return body;
}

async function executeUpstox(plan: ManualTradePlan) {
  const { token } = await getConnectedBrokerConnection("upstox").catch(()=>{throw new EntryBlockedError("Reconnect Upstox before trading.")});
  const accessToken = String(token.access_token ?? "");
  if (!accessToken) throw new Error("Upstox access token is missing. Reconnect the Upstox account.");
  const instrumentToken=plan.instrumentId.replace(/^upstox:/i,"");
  const quantity=plan.quantity;
  if(!/^(NSE|BSE)_(EQ|FO)[|][A-Z0-9]+$/i.test(instrumentToken)||!Number.isSafeInteger(quantity))throw new EntryBlockedError("Choose a tradable contract and enter whole units.");
  const [funds,positions,orders,controls]=await Promise.all([upstoxClient.funds(),upstoxClient.positions(),upstoxClient.orders(),getRiskControls("live")]);
  const rows=(positions as Row).data,book=(orders as Row).data;
  const available=Number((((funds as Row).data as Row)?.available_to_trade as Row)?.total);
  if(!Array.isArray(rows)||!Array.isArray(book)||!(available>0&&Number.isFinite(available)))throw new EntryBlockedError("Unable to verify Upstox limits.");
  const open=rows.filter(p=>Number(p.quantity)!==0);
  const dailyPnl=rows.reduce((sum,p)=>sum+Number(p.pnl??NaN),0);
  const totalExposure=open.reduce((sum,p)=>sum+Math.abs(Number(p.quantity)*Number(p.last_price||NaN)),0);
  const proposedMaxLoss=quantity*Math.abs(plan.entry-Number(plan.stopLoss));
  if(!Number.isFinite(dailyPnl+totalExposure+proposedMaxLoss)||proposedMaxLoss>available*controls.riskPerTradePct/100)throw new EntryBlockedError("Check funds and risk per trade before submitting.");
  const decision=enforceRiskControls(controls,{dailyPnl,totalExposure,openPositions:open.length,tradesToday:book.length,proposedExposure:quantity*plan.entry,proposedMaxLoss});
  if(!decision.allowed)throw new EntryBlockedError(decision.reason??"Order exceeds risk limits.");
  if(open.some(p=>p.instrument_token===instrumentToken))throw new EntryBlockedError("Manage the existing position before opening another trade.");
  await assertManualEntryAllowed("live");
  const hasStop = positive(plan.stopLoss), hasTarget = positive(plan.takeProfit);
  if (hasStop || hasTarget) {
    const rules: Row[] = [{ strategy: "ENTRY", trigger_type: "IMMEDIATE", trigger_price: plan.entry, market_protection: -1 }];
    if (hasTarget) rules.push({ strategy: "TARGET", trigger_type: "IMMEDIATE", trigger_price: Number(plan.takeProfit), market_protection: -1 });
    if (hasStop) rules.push({ strategy: "STOPLOSS", trigger_type: "IMMEDIATE", trigger_price: Number(plan.stopLoss), market_protection: -1 });
    const order = await upstoxRequest("https://api.upstox.com/v3/order/gtt/place", accessToken, {
      type: "MULTIPLE", quantity, product: "I", rules, instrument_token: instrumentToken, transaction_type: plan.side.toUpperCase(),
    });
    return { broker: "upstox", executed: true, order, quantity, protection: { stopLoss: plan.stopLoss ?? null, takeProfit: plan.takeProfit ?? null } };
  }

  const order = await upstoxRequest("https://api-hft.upstox.com/v3/order/place", accessToken, {
    quantity, product: "I", validity: "DAY", price: 0, tag: "zerion-manual", instrument_token: instrumentToken,
    order_type: "MARKET", transaction_type: plan.side.toUpperCase(), disclosed_quantity: 0, trigger_price: 0,
    is_amo: false, slice: true, market_protection: -1,
  });
  return { broker: "upstox", executed: true, order, quantity, protection: { stopLoss: null, takeProfit: null } };
}


async function executeCoinDcx(plan: ManualTradePlan) {
  const credentials = await getConnectedCoinDcxCredentials();
  const id = String(plan.instrumentId || plan.symbol);
  if (id.toLowerCase().startsWith("coindcx-futures:")) {
    const pair = id.replace(/^coindcx-futures:/i, "");
    const path="/exchange/v1/derivatives/futures/";
    const [wallets,book,positions,controls]=await Promise.all([
      coinDcxAuthRequest<Row[]>(credentials,path+"wallets"),
      coinDcxAuthRequest<Row[]>(credentials,path+"orders",{status:"open,filled,partially_filled",page:"1",size:"100",margin_currency_short_name:["USDT"]}),
      coinDcxAuthRequest<Row[]>(credentials,path+"positions",{page:"1",size:"100",margin_currency_short_name:["USDT"]}),
      getRiskControls("live")
    ]);
    const balance=Number(wallets.find(w=>w.currency_short_name==="USDT")?.balance);
    const open=positions.filter(p=>Number(p.active_pos)!==0);
    const proposedExposure=plan.quantity*plan.entry;
    const proposedMaxLoss=plan.quantity*Math.abs(plan.entry-Number(plan.stopLoss));
    if(!Number.isFinite(balance)||balance<proposedExposure||proposedMaxLoss>balance*controls.riskPerTradePct/100)
      throw new EntryBlockedError("Check USDT margin and the risk per trade.");
    if(book.length>=100||positions.length>=100||book.some(o=>o.status!=="filled"||!(Number(o.created_at)>0))||open.length)
      throw new EntryBlockedError("Review existing CoinDCX orders and positions first.");
    if((controls.stopAfterDailyLoss&&controls.dailyMaxLoss!==null)||(controls.stopAfterDailyTarget&&controls.dailyProfitTarget!==null))
      throw new EntryBlockedError("CoinDCX daily P&L could not be verified for your saved limits.");
    const today=Math.floor((Date.now()+19800000)/86400000)*86400000-19800000;
    const decision=enforceRiskControls(controls,{dailyPnl:0,totalExposure:0,openPositions:0,tradesToday:book.filter(o=>Number(o.created_at)>=today).length,proposedExposure,proposedMaxLoss});
    if(!decision.allowed)throw new EntryBlockedError(decision.reason??"Review your limits.");
    await assertManualEntryAllowed("live");
    const order = await coinDcxAuthRequest<Row[]>(credentials, "/exchange/v1/derivatives/futures/orders/create", {
      order: { side: plan.side, pair, order_type: "market", price:null, stop_price:null, total_quantity: plan.quantity, leverage: 1, notification: "no_notification", hidden: false, post_only: false, margin_currency_short_name: "USDT" },
    });
    if(!order[0]?.id||order[0].pair!==pair||order[0].status==="rejected")throw new Error("CoinDCX acknowledgement unavailable");
    let protective: unknown = null;
    let protectionWarning = "";
    const hasStop = positive(plan.stopLoss), hasTarget = positive(plan.takeProfit);
    if (hasStop && hasTarget) {
      try {
        const positions = await coinDcxAuthRequest<Row[]>(credentials, "/exchange/v1/derivatives/futures/positions", { page: "1", size: "100", pairs: pair, margin_currency_short_name: ["USDT"] });
        const pos = positions.find((row) => String(row.pair ?? "") === pair && Number(row.active_pos)===(plan.side==="buy"?plan.quantity:-plan.quantity));
        if (!pos?.id) throw new Error("CoinDCX futures position was not visible yet for native TPSL attachment");
        protective = await coinDcxAuthRequest<Row>(credentials, "/exchange/v1/derivatives/futures/positions/create_tpsl", {
          id: String(pos.id),
          take_profit: { stop_price: String(plan.takeProfit), order_type: "take_profit_market" },
          stop_loss: { stop_price: String(plan.stopLoss), order_type: "stop_market" },
        });
      } catch {
        protectionWarning = "Order accepted. Check CoinDCX immediately. SL and target are unconfirmed.";
      }
    } else if (hasStop || hasTarget) {
      // CoinDCX's full-position create_tpsl contract requires both legs. Do not create an
      // unsafe opposite standalone order that could reverse a position after a manual exit.
      protectionWarning = `Primary CoinDCX futures order was accepted. The provider's full-position TPSL endpoint requires both SL and target together, so the single requested ${hasStop ? "stop loss" : "target"} was not silently represented as attached protection.`;
    }
    return { broker: "coindcx", product: "futures", executed: true, order, protective, protectionWarning: protectionWarning || null, quantity: plan.quantity };
  }

  throw new EntryBlockedError("This spot instrument has no verified protective order route.");
}

async function executeMt5(plan: ManualTradePlan) {
  const credentials = await getConnectedMt5Credentials().catch(()=>{throw new EntryBlockedError("Connect and verify your real MT5 account.")});
  if(credentials.environment!=="real")throw new EntryBlockedError("Connect a verified real MT5 account.");
  const [account,controls]=await Promise.all([mt5BridgeClient.account(credentials),getRiskControls("live")]);
  if(account.manual_limits_v1!==true||account.trade_mode!==2||!account.trade_allowed||Number(account.login)!==Number(credentials.login))throw new EntryBlockedError("MT5 needs a verified real account and a terminal supporting risk checks.");
  const symbol = String(plan.instrumentId || plan.symbol).replace(/^forex:/i, "");
  const order = await mt5BridgeClient.orderPlace(credentials, {
    symbol, side: plan.side, volume: plan.quantity, limits:controls, reviewed_price:plan.entry,
    ...(positive(plan.stopLoss) ? { stop_loss: Number(plan.stopLoss) } : {}),
    ...(positive(plan.takeProfit) ? { take_profit: Number(plan.takeProfit) } : {}),
    auto_trailing: Boolean(plan.autoTrailing && positive(plan.stopLoss)),
    comment: "Zerion manual chart trade",
  }, `manual-${crypto.randomUUID()}`);
  return { broker: "exness-mt5", executed: true, order, quantity: plan.quantity };
}

export async function executeManualTrade(mode: "paper" | "live", plan: ManualTradePlan) {
  await assertManualEntryAllowed(mode);
  if (mode === "paper") return executePaper(plan);
  if(plan.market==="indian-index")throw new EntryBlockedError("Choose a tradable contract from the option chain.");
  if(plan.market==="crypto"&&!(await verifiedCoinIp()))throw new EntryBlockedError("CoinDCX needs a verified fixed outbound IP. No real order was sent.");
  if(plan.autoTrailing)throw new EntryBlockedError("Trailing stops are unavailable for this ticket.");
  const [quote,controls]=await Promise.all([quoteStore.get(plan.instrumentId),getRiskControls("live")]);
  if(!executableQuote(quote,plan.instrumentId)||baseSymbol(quote.symbol)!==baseSymbol(plan.symbol))throw new EntryBlockedError("Refresh this instrument for a matching, current quote.");
  const reason=manualLevels(plan,quote.price,controls.minRiskReward);
  if(reason)throw new EntryBlockedError(reason);
  plan={...plan,entry:quote.price};
  if (plan.market === "forex") return executeMt5(plan);
  if (plan.market === "crypto") return executeCoinDcx(plan);
  return executeUpstox(plan);
}
