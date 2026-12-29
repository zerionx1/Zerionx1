import { indexSessionOpen } from "@/lib/market-data/index-session";
import { upstoxClient } from "@/lib/brokers/upstox-client";
import { verifiedSetup } from "@/lib/agents/high-probability";
import { freshReview } from "@/lib/risk/manual-review";
import { arm } from "@/lib/paper/supervisor";
import { paperStore } from "@/lib/paper/paper-store";
import { reviewLevels } from "@/lib/risk/review-levels";
import { hasPermission } from "@/lib/auth/permissions";

import {
  assertManualEntryAllowed,
  EntryBlockedError,
} from "@/lib/risk/entry-safety";
import { currentUser, select } from "@/lib/supabase/rest";
import { fail, ok } from "@/lib/security/api-response";
import { tradeGeometry } from "@/lib/risk/trade-geometry";

type Row = Record<string, unknown>;
const record = (value: unknown): Row =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Row)
    : {};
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
    if (body.mode === "live")
      return fail(
        "RETEST_UNSUPPORTED",
        "This broker has no verified protected retest order for this instrument. No order sent.",
        409,
      );
    if (body.stopLoss !== scannerStop || body.takeProfit !== scannerTarget)
      return fail("LEVELS", "Review the original levels again.", 409);
    const account = await paperStore.getAccount();
    const watch = await arm(user.id, account.id, opportunity, quantity);
    return ok({
      watch,
      proposalId: watch?.id,
      message: "Waiting for the original price. Check Orders to cancel.",
    });
  } catch (error) {
    if (error instanceof Error && error.message === "size")
      return fail(
        "SIZE",
        "Reduce quantity to fit available cash and risk limits.",
        422,
      );
    return fail(
      "RETEST",
      "Check Orders for a pending entry, an existing position or an expired setup.",
      409,
    );
  }
}
