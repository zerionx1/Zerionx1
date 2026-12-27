import { executableQuote } from "@/lib/market-data/executable-quote";
import "server-only";
import { paperEntryGuard } from "@/lib/risk/paper-entry-guard";
import { getRiskControls } from "@/lib/risk/trading-risk-controls";
import { EntryBlockedError,assertNewEntryAllowed } from "@/lib/risk/entry-safety";

import { getConnectedBrokerConnection, getConnectedMt5Credentials } from "@/lib/brokers/connection-store";
import { getConnectedCoinDcxCredentials } from "@/lib/brokers/coindcx-client";
import { coinDcxAuthRequest, getCoinDcxMarketDetails } from "@/lib/brokers/coindcx-core";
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
  if(account.currency==="INR" && /^coindcx(?:-futures)?:.+_USDT$/i.test(plan.instrumentId)){
    const held=positions.find(p=>p.instrumentId===plan.instrumentId && p.quantity!==0);
    if(held)paperRate=held.paperRate??1;
    else {
      const fx=await quoteStore.get("coindcx:B-USDT_INR").catch(()=>null);
      if(!executableQuote(fx,"coindcx:B-USDT_INR"))throw new EntryBlockedError("USDT/INR is unavailable. Try again when its price updates.");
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

async function resolveUpstoxInstrument(plan: ManualTradePlan) {
  const fromPlan = plan.instrumentId.replace(/^upstox:/i, "");
  if (fromPlan.includes("|")) return { instrumentToken: fromPlan, lotSize: 1 };
  const result = await upstoxClient.instrumentSearch(plan.symbol) as Row;
  const rows = Array.isArray(result.data) ? result.data as Row[] : [];
  const hit = rows.find((r) => {
    const key = String(r.instrument_key ?? r.instrument_token ?? "");
    const name = String(r.trading_symbol ?? r.name ?? r.short_name ?? "");
    return key.includes("|") && baseSymbol(name) === baseSymbol(plan.symbol);
  }) ?? rows.find((r) => String(r.instrument_key ?? r.instrument_token ?? "").includes("|"));
  if (!hit) throw new Error(`No tradeable Upstox instrument found for ${plan.symbol}`);
  return { instrumentToken: String(hit.instrument_key ?? hit.instrument_token), lotSize: Math.max(1, Math.trunc(Number(hit.lot_size) || 1)) };
}

async function upstoxRequest(url: string, token: string, payload: Row) {
  const response = await fetch(url, {
    method: "POST", cache: "no-store",
    headers: { Accept: "application/json", Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({})) as Row;
  if (!response.ok) {
    const errors = Array.isArray(body.errors) ? body.errors as Row[] : [];
    throw new Error(String(errors[0]?.message ?? body.message ?? `Upstox request failed (${response.status})`));
  }
  return body;
}

async function executeUpstox(plan: ManualTradePlan) {
  const { token } = await getConnectedBrokerConnection("upstox");
  const accessToken = String(token.access_token ?? "");
  if (!accessToken) throw new Error("Upstox access token is missing. Reconnect the Upstox account.");
  const { instrumentToken, lotSize } = await resolveUpstoxInstrument(plan);
  const quantity = Math.trunc(plan.quantity);
  if (quantity <= 0) throw new Error("Quantity must be greater than zero");
  if (quantity % lotSize !== 0) throw new Error(`Quantity must be a multiple of the Upstox lot size (${lotSize})`);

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


async function resolveCoinDcxMarket(plan: ManualTradePlan) {
  const details = await getCoinDcxMarketDetails();
  const wanted = baseSymbol(plan.symbol);
  const hit = details.find((row) => baseSymbol(String(row.coindcx_name ?? row.symbol ?? "")) === wanted)
    ?? details.find((row) => baseSymbol(String(row.pair ?? "")) === wanted);
  if (!hit) return { market: wanted, ecode: "B" };
  const pair = String(hit.pair ?? "");
  return { market: String(hit.coindcx_name ?? hit.symbol ?? wanted), ecode: pair.includes("-") ? pair.split("-", 1)[0] || "B" : "B" };
}

async function executeCoinDcx(plan: ManualTradePlan) {
  const credentials = await getConnectedCoinDcxCredentials();
  const id = String(plan.instrumentId || plan.symbol);
  if (id.toLowerCase().startsWith("coindcx-futures:")) {
    const pair = id.replace(/^coindcx-futures:/i, "");
    const order = await coinDcxAuthRequest<Row>(credentials, "/exchange/v1/derivatives/futures/orders/create", {
      order: { side: plan.side, pair, order_type: "market_order", total_quantity: plan.quantity, leverage: 1, notification: "no_notification", hidden: false, post_only: false, margin_currency_short_name: ["USDT"] },
    });
    let protective: unknown = null;
    let protectionWarning = "";
    const hasStop = positive(plan.stopLoss), hasTarget = positive(plan.takeProfit);
    if (hasStop && hasTarget) {
      try {
        const positions = await coinDcxAuthRequest<Row[]>(credentials, "/exchange/v1/derivatives/futures/positions", { page: "1", size: "100", pairs: pair, margin_currency_short_name: ["USDT"] });
        const pos = positions.find((row) => String(row.pair ?? "") === pair && Math.abs(Number(row.active_pos ?? 0)) > 0)
          ?? positions.find((row) => Math.abs(Number(row.active_pos ?? 0)) > 0);
        if (!pos?.id) throw new Error("CoinDCX futures position was not visible yet for native TPSL attachment");
        protective = await coinDcxAuthRequest<Row>(credentials, "/exchange/v1/derivatives/futures/positions/create_tpsl", {
          id: String(pos.id),
          take_profit: { stop_price: String(plan.takeProfit), order_type: "take_profit_market" },
          stop_loss: { stop_price: String(plan.stopLoss), order_type: "stop_market" },
        });
      } catch (error) {
        protectionWarning = `Primary CoinDCX futures order was accepted, but native SL/target attachment needs attention: ${error instanceof Error ? error.message : "TPSL attachment failed"}`;
      }
    } else if (hasStop || hasTarget) {
      // CoinDCX's full-position create_tpsl contract requires both legs. Do not create an
      // unsafe opposite standalone order that could reverse a position after a manual exit.
      protectionWarning = `Primary CoinDCX futures order was accepted. The provider's full-position TPSL endpoint requires both SL and target together, so the single requested ${hasStop ? "stop loss" : "target"} was not silently represented as attached protection.`;
    }
    return { broker: "coindcx", product: "futures", executed: true, order, protective, protectionWarning: protectionWarning || null, quantity: plan.quantity };
  }

  const market = await resolveCoinDcxMarket(plan);
  const order = await coinDcxAuthRequest<Row>(credentials, "/exchange/v1/margin/create", {
    market: market.market, quantity: plan.quantity, side: plan.side, order_type: "market_order", leverage: 1,
    ...(positive(plan.stopLoss) ? { stop_price: Number(plan.stopLoss) } : {}),
    ...(positive(plan.takeProfit) ? { target_price: Number(plan.takeProfit) } : {}),
    trailing_sl: Boolean(plan.autoTrailing && positive(plan.stopLoss)), ecode: market.ecode,
  });
  return { broker: "coindcx", product: "margin", executed: true, order, quantity: plan.quantity };
}

async function executeMt5(plan: ManualTradePlan) {
  const credentials = await getConnectedMt5Credentials();
  const symbol = String(plan.instrumentId || plan.symbol).replace(/^forex:/i, "");
  const order = await mt5BridgeClient.orderPlace(credentials, {
    symbol, side: plan.side, volume: plan.quantity,
    ...(positive(plan.stopLoss) ? { stop_loss: Number(plan.stopLoss) } : {}),
    ...(positive(plan.takeProfit) ? { take_profit: Number(plan.takeProfit) } : {}),
    auto_trailing: Boolean(plan.autoTrailing && positive(plan.stopLoss)),
    comment: "Zerion manual chart trade",
  }, `manual-${crypto.randomUUID()}`);
  return { broker: "exness-mt5", executed: true, order, quantity: plan.quantity };
}

export async function executeManualTrade(mode: "paper" | "live", plan: ManualTradePlan) {
  await assertNewEntryAllowed(mode);
  if (mode === "paper") return executePaper(plan);
  if (plan.market === "forex") return executeMt5(plan);
  if (plan.market === "crypto") return executeCoinDcx(plan);
  return executeUpstox(plan);
}
