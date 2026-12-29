import { indexSessionOpen } from "@/lib/market-data/index-session";
import { upstoxClient } from "@/lib/brokers/upstox-client";
import { verifiedSetup } from "@/lib/agents/high-probability";
import { freshReview } from "@/lib/risk/manual-review";
import { createHash } from "node:crypto";
import { reviewLevels } from "@/lib/risk/review-levels";
import { hasPermission } from "@/lib/auth/permissions";
import { PersistenceError } from "@/lib/supabase/rest";
import {
  assertManualEntryAllowed,
  EntryBlockedError,
} from "@/lib/risk/entry-safety";
import { currentUser, insert, select, update } from "@/lib/supabase/rest";
import { fail, ok } from "@/lib/security/api-response";
import {
  executeManualTrade,
  ManualRiskConfirmationRequiredError as RiskConfirmationRequiredError,
} from "@/lib/execution/manual-trade-executor";
import { quoteStore } from "@/lib/market/quote-store";
import { emitUserNotification } from "@/lib/notifications/notification-events";
import { tradeGeometry } from "@/lib/risk/trade-geometry";

type Row = Record<string, unknown>;
const record = (value: unknown): Row =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Row)
    : {};
const brokerFor = (market: string) =>
  market === "crypto"
    ? "coindcx"
    : market === "forex"
      ? "exness-mt5"
      : "upstox";

export async function POST(
  request: Request,
  context: { params: Promise<{ opportunityId: string }> },
) {
  try {
    const user = await currentUser(),
      { opportunityId } = await context.params;
    const body = (await request.json().catch(() => null)) as {
      reviewedAt?: number;
      clientOrderId?: string;
      entry?: number;
      side?: string;
      symbol?: string;
      stopLoss?: number;
      takeProfit?: number;
      confirmed?: boolean;
      mode?: "paper" | "live";
      quantity?: number;
      autoTrailing?: boolean;
      riskOverrideConfirmed?: boolean;
    } | null;
    if (
      body?.confirmed !== true ||
      (body.mode !== "paper" && body.mode !== "live")
    )
      return fail(
        "CONFIRMATION_REQUIRED",
        "Explicit Paper or Real confirmation is required",
        400,
      );
    if (body.mode === "paper" && !hasPermission(user.role, "paper.trade"))
      return fail(
        "FORBIDDEN",
        "Paper trading is unavailable for this account.",
        403,
      );
    if (
      body.mode === "live" &&
      (!hasPermission(user.role, "live.trade") ||
        !freshReview(body.clientOrderId, body.reviewedAt))
    )
      return fail("REVIEW", "Review this real order again.", 403);
    try {
      await assertManualEntryAllowed(body.mode);
    } catch (e) {
      return fail(
        "ENTRY_BLOCKED",
        e instanceof EntryBlockedError ? e.message : "New entries are paused",
        423,
      );
    }
    const quantity = Number(body.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0)
      return fail(
        "INVALID_QUANTITY",
        "Quantity must be greater than zero",
        400,
      );

    const opportunity = (
      await select(
        "agent_opportunities",
        `id=eq.${encodeURIComponent(opportunityId)}&status=eq.active&limit=1`,
      )
    )[0];
    if (!opportunity)
      return fail(
        "OPPORTUNITY_NOT_FOUND",
        "Opportunity not found or no longer active",
        404,
      );
    if (
      opportunity.market === "india" &&
      !(await indexSessionOpen(upstoxClient.indexSession))
    )
      return fail(
        "SESSION_CLOSED",
        "No confirmed normal NSE session. This idea cannot be submitted.",
        409,
      );
    const expiresAt = Date.parse(String(opportunity.expires_at ?? ""));
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now())
      return fail(
        "OPPORTUNITY_EXPIRED",
        "This setup is no longer current.",
        410,
      );

    if (!verifiedSetup(opportunity.analysis))
      return fail(
        "HISTORY",
        "This setup does not meet the historical probability filter.",
        409,
      );
    const analysis = record(opportunity.analysis),
      plan = record(analysis.tradePlan),
      targets = Array.isArray(plan.targets) ? plan.targets : [];
    const side = String(plan.side ?? "").toLowerCase();
    const entry = Number(plan.entry),
      scannerStop = Number(plan.stopLoss),
      scannerTarget = Number(targets[0]);
    const suggestedRiskReward = Number(plan.riskReward),
      qualityScore = Number(plan.qualityScore);
    if (
      (side !== "buy" && side !== "sell") ||
      !(Number(opportunity.confidence) >= 70) ||
      !(qualityScore >= 74) ||
      !(suggestedRiskReward >= 3)
    )
      return fail("SETUP_NOT_QUALIFIED", "Setup no longer qualifies.", 422);
    if (
      entry !== body.entry ||
      side !== body.side ||
      opportunity.symbol !== body.symbol
    )
      return fail(
        "SETUP_CHANGED",
        "Setup changed. Review the latest prices.",
        409,
      );
    const baseline = tradeGeometry(side, entry, scannerStop, scannerTarget);
    if (!baseline.valid || baseline.riskReward + 1e-9 < 3)
      return fail("INVALID_SETUP", "Setup no longer qualifies.", 422);
    const levels = reviewLevels(
      side,
      entry,
      scannerStop,
      body.stopLoss,
      body.takeProfit,
    );
    if (!levels)
      return fail(
        "INVALID_LEVELS",
        "Check stop and target direction against entry.",
        422,
      );
    const { stopLoss, takeProfit, riskReward } = levels;
    // The same owner, mode and active opportunity can reserve only one submission.
    const digest = createHash("sha256")
      .update([user.id, body.mode, String(opportunity.id)].join("/"))
      .digest("hex");
    const id = [
      digest.slice(0, 8),
      digest.slice(8, 12),
      "4" + digest.slice(13, 16),
      "a" + digest.slice(17, 20),
      digest.slice(20, 32),
    ].join("-");
    const market = String(opportunity.market ?? "india"),
      broker = body.mode === "paper" ? "paper" : brokerFor(market),
      now = new Date().toISOString();
    const orderPayload = {
      opportunityId,
      symbol: String(opportunity.symbol),
      market,
      side,
      quantity,
      entry,
      stopLoss,
      takeProfit,
      riskReward,
      suggestedRiskReward,
      userReviewed: true,
      qualityScore,
      support: plan.support ?? null,
      resistance: plan.resistance ?? null,
      instrumentId: plan.instrumentId ?? null,
      executionSymbol: plan.executionSymbol ?? null,
      trailing: plan.trailing ?? null,
      autoTrailing: body.autoTrailing === true,
      riskOverrideConfirmed: false,
      trailingLastStop: stopLoss,
    };
    const reservation = {
      id,
      owner_id: user.id,
      broker_key: broker,
      strategy_id: null,
      mode: body.mode,
      status: "executing",
      symbol: opportunity.symbol,
      order_payload: orderPayload,
      rationale: [String(opportunity.reason)],
      confidence: opportunity.confidence,
      confirmed_at: now,
      expires_at: opportunity.expires_at,
      created_at: now,
      updated_at: now,
    };
    // Only a paper order known to have stopped before submission can be corrected.
    let proposals: Row[];
    try {
      proposals = await insert<Row>("trade_proposals", reservation);
    } catch (error) {
      if (
        body.mode !== "paper" ||
        !(error instanceof PersistenceError) ||
        error.status !== 409
      )
        throw error;
      proposals = await update<Row>(
        "trade_proposals",
        `id=eq.${id}&owner_id=eq.${user.id}&mode=eq.paper&status=in.(risk-blocked,awaiting-risk-confirmation)`,
        { ...reservation, execution_result: {} },
      );
      if (!proposals.length) throw error;
    }
    const proposal = proposals[0];
    if (!proposal?.id)
      return fail(
        "PROPOSAL_CREATE_FAILED",
        "Unable to create approved trade record",
        500,
      );

    try {
      const quote = await quoteStore.get(
        String(plan.instrumentId || opportunity.symbol),
      );
      if (
        !quote ||
        !plan.instrumentId ||
        quote.instrumentId !== plan.instrumentId ||
        Date.now() >= expiresAt
      )
        throw new EntryBlockedError(
          "No current price. Review this instrument on the chart.",
        );
      const execution = await executeManualTrade(body.mode, {
        instrumentId: quote.instrumentId,
        symbol: quote.symbol,
        market:
          market === "crypto"
            ? "crypto"
            : market === "forex"
              ? "forex"
              : quote.instrumentId.includes("_INDEX|")
                ? "indian-index"
                : "indian-equity",
        side,
        quantity,
        entry,
        stopLoss,
        takeProfit,
        riskOverrideConfirmed: body.riskOverrideConfirmed === true,
      });
      await update(
        "trade_proposals",
        `owner_id=eq.${user.id}&id=eq.${encodeURIComponent(String(proposal.id))}`,
        {
          status: body.mode === "paper" ? "executed" : "submitted",
          execution_result: execution,
          order_payload: { ...orderPayload, execution },
          updated_at: new Date().toISOString(),
        },
      );
      await emitUserNotification({
        kind:
          body.mode === "paper" ? "paper-order-filled" : "live-order-update",
        title: `${String(opportunity.symbol)} order accepted`,
        body: `${body.mode === "paper" ? "Paper" : "Real"} ${side.toUpperCase()} · quantity ${quantity} · SL ${stopLoss} · Target ${takeProfit}`,
        priority: "normal",
        eventKey: `execution:${proposal.id}:accepted`,
        actionUrl: "/dashboard/positions",
        data: {
          proposalId: proposal.id,
          opportunityId,
          symbol: opportunity.symbol,
          side,
          quantity,
          mode: body.mode,
          riskReward,
          userReviewed: true,
          status: "accepted",
        },
      }).catch(() => {});
      return ok(
        {
          proposal: {
            ...proposal,
            status: body.mode === "paper" ? "executed" : "submitted",
          },
          executionStarted: true,
          execution,
          nextAction: { url: "/dashboard/positions", mode: body.mode, broker },
          message:
            ("protectionWarning" in execution && execution.protectionWarning) ||
            `${body.mode === "paper" ? "Paper" : "Real"} order submitted.`,
        },
        201,
      );
    } catch (executionError) {
      if (executionError instanceof RiskConfirmationRequiredError) {
        await update(
          "trade_proposals",
          `owner_id=eq.${user.id}&id=eq.${encodeURIComponent(String(proposal.id))}`,
          {
            status: "awaiting-risk-confirmation",
            execution_result: {
              ok: false,
              code: executionError.code,
              ...executionError.details,
            },
            updated_at: new Date().toISOString(),
          },
        ).catch(() => {});
        return fail(
          executionError.code,
          executionError.message,
          409,
          executionError.details,
        );
      }
      const message =
        executionError instanceof EntryBlockedError
          ? executionError.message
          : "Unable to confirm order status. Review your orders before retrying.";
      await update(
        "trade_proposals",
        `owner_id=eq.${user.id}&id=eq.${encodeURIComponent(String(proposal.id))}`,
        {
          status:
            executionError instanceof EntryBlockedError && body.mode === "paper"
              ? "risk-blocked"
              : body.mode === "live"
                ? "reconciliation-required"
                : "execution-failed",
          execution_result: { ok: false, error: message },
          updated_at: new Date().toISOString(),
        },
      ).catch(() => {});
      await emitUserNotification({
        kind:
          body.mode === "paper" ? "paper-order-rejected" : "live-order-update",
        title: `${String(opportunity.symbol)} · ${executionError instanceof EntryBlockedError ? "Order blocked" : "Check order status"}`,
        body: message,
        priority: "high",
        eventKey: `execution:${proposal.id}:rejected`,
        actionUrl: "/dashboard/notifications",
        data: {
          proposalId: proposal.id,
          symbol: opportunity.symbol,
          quantity,
          mode: body.mode,
          status: "rejected",
        },
      }).catch(() => {});
      return fail("APPROVED_TRADE_EXECUTION_FAILED", message, 502);
    }
  } catch (error) {
    if (error instanceof PersistenceError && error.status === 409)
      return fail(
        "ALREADY_SUBMITTED",
        "This idea was already submitted. Check your orders.",
        409,
      );
    return fail(
      "OPPORTUNITY_APPROVAL_FAILED",
      "Unable to approve this opportunity",
      400,
    );
  }
}
