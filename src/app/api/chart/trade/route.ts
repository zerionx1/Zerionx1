import { EntryBlockedError,assertManualEntryAllowed } from "@/lib/risk/entry-safety";
import { executeManualTrade, ManualRiskConfirmationRequiredError } from "@/lib/execution/manual-trade-executor";
import { emitUserNotification } from "@/lib/notifications/notification-events";
import { fail, ok } from "@/lib/security/api-response";
import { currentUser, insert, update } from "@/lib/supabase/rest";
import type { MarketKind } from "@/types/market";

import {freshReview} from "@/lib/risk/manual-review";
import {hasPermission} from "@/lib/auth/permissions";
type Body = { clientOrderId?:string; reviewedAt?:number;
  confirmed?: boolean; mode?: "paper" | "live"; instrumentId?: string; symbol?: string; market?: MarketKind;
  side?: "buy" | "sell"; quantity?: number; entry?: number; stopLoss?: number; takeProfit?: number;
  autoTrailing?: boolean; riskOverrideConfirmed?: boolean; strategy?: string; rationale?: string;
};
const markets = new Set<MarketKind>(["indian-equity", "indian-index", "indian-futures", "indian-options", "crypto", "forex"]);
const positive = (v: unknown) => Number.isFinite(Number(v)) && Number(v) > 0;
function brokerFor(mode: "paper" | "live", market: MarketKind) { if (mode === "paper") return "paper"; if (market === "crypto") return "coindcx"; if (market === "forex") return "exness-mt5"; return "upstox"; }
function providerIdentityOk(instrumentId: string, market: MarketKind) { const value = instrumentId.toLowerCase(); if (market === "crypto") return value.startsWith("coindcx:") || value.startsWith("coindcx-futures:"); if (market === "forex") return value.startsWith("forex:"); return value.startsWith("upstox:"); }
function levelOk(side: "buy" | "sell", entry: number, stopLoss?: number, takeProfit?: number) {
  if (positive(stopLoss) && (side === "buy" ? Number(stopLoss) >= entry : Number(stopLoss) <= entry)) return { ok: false, message: "Stop loss is on the wrong side of entry" };
  if (positive(takeProfit) && (side === "buy" ? Number(takeProfit) <= entry : Number(takeProfit) >= entry)) return { ok: false, message: "Target is on the wrong side of entry" };
  return { ok: true, message: "" };
}
function rr(entry: number, stopLoss?: number, takeProfit?: number) {
  if (!positive(stopLoss) || !positive(takeProfit)) return null;
  const risk = Math.abs(entry - Number(stopLoss));
  return risk > 0 ? Math.abs(Number(takeProfit) - entry) / risk : null;
}

export async function POST(request: Request) {
  const user = await currentUser().catch(()=>null);
  if(!user)return fail("AUTH","Sign in again before placing an order.",401);
  const body = await request.json().catch(() => null) as Body | null;
  if (!body || body.confirmed !== true || (body.mode !== "paper" && body.mode !== "live") || !body.market || !markets.has(body.market)) return fail("CONFIRMATION_REQUIRED", "Explicit Paper or Live confirmation with a supported market is required", 400);
  if(!hasPermission(user.role,body.mode==="paper"?"paper.trade":"live.trade"))return fail("FORBIDDEN","Trading unavailable for this role.",403);
  if(body.mode==="live"&&!freshReview(body.clientOrderId,body.reviewedAt))return fail("REVIEW","Review the real order again.",409);
  const instrumentId = String(body.instrumentId ?? "").trim(), symbol = String(body.symbol ?? "").trim(), side = body.side;
  const quantity = Number(body.quantity), entry = Number(body.entry);
  if([body.stopLoss,body.takeProfit].some(v=>v!=null&&!positive(v)))return fail("INVALID_LEVEL","Enter positive prices or leave the optional fields blank.",422);
  const stopLoss = positive(body.stopLoss) ? Number(body.stopLoss) : undefined;
  const takeProfit = positive(body.takeProfit) ? Number(body.takeProfit) : undefined;
  if (!instrumentId || !symbol || (side!=="buy"&&side!=="sell") || !positive(quantity) || !positive(entry)) return fail("VALIDATION_ERROR", "Instrument, symbol, side, quantity and entry are required. Stop loss and target are optional for manual trades.", 400);
  if (!providerIdentityOk(instrumentId, body.market)) return fail("PROVIDER_MISMATCH", "Selected instrument does not match the execution provider for this market", 422);
  const geometry = levelOk(side, entry, stopLoss, takeProfit);
  if (!geometry.ok) return fail("INVALID_RISK_GEOMETRY", geometry.message, 422);

  try{await assertManualEntryAllowed(body.mode)}catch(e){return fail("ENTRY_BLOCKED",e instanceof EntryBlockedError?e.message:"New entries are paused",423)}
  const selectedRiskReward = rr(entry, stopLoss, takeProfit), broker = brokerFor(body.mode, body.market), manualId = `manual-${crypto.randomUUID()}`, now = new Date().toISOString();
  const orderPayload = { manualId, instrumentId, symbol, market: body.market, side, quantity, entry, stopLoss: stopLoss ?? null, takeProfit: takeProfit ?? null, riskReward: selectedRiskReward, zerionSuggestionBaseline: 3, protectionOptional: true, autoTrailing: body.autoTrailing === true, riskOverrideConfirmed: body.riskOverrideConfirmed === true, source: "chart-execution-panel" };
  const created = await insert<Record<string, unknown>>("trade_proposals", { ...(freshReview(body.clientOrderId,body.reviewedAt)?{id:body.clientOrderId}:{}), owner_id: user.id, broker_key: broker, strategy_id: null, mode: body.mode, status: "executing", symbol, order_payload: orderPayload, rationale: [String(body.strategy ?? "Zerion chart manual execution"), String(body.rationale ?? "User-confirmed manual chart execution")], confidence: null, confirmed_at: now, created_at: now, updated_at: now }).catch(()=>[]);
  const proposal = created[0];
  if (!proposal?.id&&body.mode==="live")return fail("REVIEW_REQUIRED","Could not reserve this order. Check existing broker orders before submitting again.",409);
  if (!proposal?.id) return fail("PROPOSAL_CREATE_FAILED", "Order was not sent. Could not save it. Refresh and try again.", 500);

  try {
    const execution = await executeManualTrade(body.mode, { instrumentId, symbol, market: body.market, side, quantity, entry, stopLoss, takeProfit, autoTrailing: body.autoTrailing === true, riskOverrideConfirmed: body.riskOverrideConfirmed === true, strategy: body.strategy });
    await update("trade_proposals", `owner_id=eq.${user.id}&id=eq.${encodeURIComponent(String(proposal.id))}`, { status: body.mode==="live"?"submitted":"executed", execution_result: execution, order_payload: { ...orderPayload, execution }, updated_at: new Date().toISOString() }).catch(()=>null);
    const result = execution && typeof execution === "object" ? execution as Record<string, unknown> : {};
    const protectionWarning = typeof result.protectionWarning === "string" ? result.protectionWarning : "";
    const protection = `${stopLoss ? `SL ${stopLoss}` : "No SL"} · ${takeProfit ? `Target ${takeProfit}` : "No target"}${selectedRiskReward ? ` · R:R 1:${selectedRiskReward.toFixed(2)}` : ""}`;
    await emitUserNotification({ kind: body.mode === "paper" ? "paper-order-filled" : "live-order-update", title: `${symbol} ${body.mode === "paper" ? "paper" : "live"} order accepted`, body: `${side.toUpperCase()} ${quantity} · Entry ${entry} · ${protection}`, priority: "normal", eventKey: `chart-trade:${proposal.id}:accepted`, actionUrl: "/dashboard/positions", data: { proposalId: proposal.id, manualId, broker, instrumentId, symbol, side, quantity, riskReward: selectedRiskReward, status: "accepted", protectionWarning: protectionWarning || null } }).catch(() => {});
    if (protectionWarning) await emitUserNotification({ kind: "system-warning", title: `${symbol} protection warning`, body: protectionWarning, priority: "high", eventKey: `chart-trade:${proposal.id}:protection-warning`, actionUrl: "/dashboard/positions", data: { proposalId: proposal.id, broker, instrumentId, symbol, status: "protection-warning" } }).catch(() => {});
    return ok({ proposalId: proposal.id, broker, execution, riskReward: selectedRiskReward, protectionWarning: protectionWarning || null, message: protectionWarning || `${body.mode === "paper" ? "Paper" : "Live"} ${side.toUpperCase()} submitted for ${symbol}.` }, 201);
  } catch (error) {
    if (error instanceof ManualRiskConfirmationRequiredError) {
      await update("trade_proposals", `owner_id=eq.${user.id}&id=eq.${encodeURIComponent(String(proposal.id))}`, { status: "awaiting-risk-confirmation", execution_result: { ok: false, code: error.code, ...error.details }, updated_at: new Date().toISOString() }).catch(() => {});
      return fail(error.code, error.message, 409, error.details);
    }
    const uncertain=body.mode==="live"&&!(error instanceof EntryBlockedError);
    const message = error instanceof EntryBlockedError ? error.message : "Unable to confirm order status. Review your orders before retrying.";
    await update("trade_proposals", `owner_id=eq.${user.id}&id=eq.${encodeURIComponent(String(proposal.id))}`, { status: uncertain?"reconciliation-required":"execution-failed", execution_result: { ok: false, error: message }, updated_at: new Date().toISOString() }).catch(() => {});
    await emitUserNotification({ kind: body.mode === "paper" ? "paper-order-rejected" : "live-order-update", title: uncertain?`${symbol} · Check broker status`:`${symbol} order rejected`, body: message, priority: "high", eventKey: `chart-trade:${proposal.id}:rejected`, actionUrl: "/dashboard/notifications", data: { proposalId: proposal.id, broker, instrumentId, symbol, status: uncertain?"unconfirmed":"rejected" } }).catch(() => {});
    return fail(uncertain?"CHECK_BROKER":"CHART_EXECUTION_FAILED", message, uncertain?502:422);
  }
}
