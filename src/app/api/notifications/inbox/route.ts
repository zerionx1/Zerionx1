import { developing } from "@/lib/agents/watchlist";
import { verifiedSetup } from "@/lib/agents/high-probability";
import { eligible } from "@/lib/agents/eligible";
import { sizes } from "@/lib/agents/sizing";
import { currentUser, select, update, supabaseRest } from "@/lib/supabase/rest";
import { fail, ok } from "@/lib/security/api-response";

type Row = Record<string, unknown>;
const record = (v: unknown): Row =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {};

function isFeedNoise(row: Row) {
  const kind = String(row.kind ?? "").toLowerCase();
  const title = String(row.title ?? "").toLowerCase();
  const body = String(row.body ?? "").toLowerCase();
  return (
    kind === "market-feed-status" ||
    kind === "feed-status" ||
    title.includes("market feed disconnected") ||
    body.includes("stopped receiving fresh provider ticks")
  );
}
function stableKey(row: Row) {
  return String(
    row.event_key ??
      row.opportunity_id ??
      `${row.kind}:${row.title}:${row.body}`,
  );
}
function dedupe(rows: Row[]) {
  const used = new Set<string>();
  return rows.filter((row) => {
    if (isFeedNoise(row)) return false;
    const key = stableKey(row);
    if (used.has(key)) return false;
    used.add(key);
    return true;
  });
}
function eventData(row: Row, analysis: Row, plan: Row, quality: number) {
  const validation = record(analysis.validation);
  const side = String(plan.side ?? row.direction ?? "").toLowerCase();
  const entry = Number(plan.entry ?? row.price),
    stopLoss = Number(plan.stopLoss);
  const riskDistance = Math.abs(entry - stopLoss);
  const calculatedTarget =
    Number.isFinite(entry) &&
    Number.isFinite(stopLoss) &&
    riskDistance > 0 &&
    (side === "buy" || side === "sell")
      ? side === "buy"
        ? entry + riskDistance * 3
        : entry - riskDistance * 3
      : null;
  const target = Array.isArray(plan.targets) ? Number(plan.targets[0]) : NaN;
  const exactTarget =
    Number.isFinite(target) && target > 0 ? target : calculatedTarget;
  return {
    symbol: row.symbol,
    market: row.market,
    direction: row.direction,
    setupScore: row.confidence,
    qualityScore: quality,
    probability: plan.probability ?? null,
    probabilityLow: plan.probabilityLow ?? null,
    probabilityHigh: plan.probabilityHigh ?? null,
    probabilitySample: plan.probabilitySample ?? 0,
    probabilityState: plan.probabilityState ?? "collecting",
    validationState: validation.calibrated ? "calibrated" : "collecting",
    observedWinRate: validation.winRate ?? null,
    validationSample: validation.sampleSize ?? 0,
    entry: plan.entry ?? row.price ?? null,
    quantity: null,
    stopLoss: plan.stopLoss ?? null,
    target: exactTarget,
    support: plan.support ?? null,
    resistance: plan.resistance ?? null,
    maxRisk: plan.maxLossPercent ?? null,
    riskReward: plan.riskReward ?? null,
    instrumentId: plan.instrumentId ?? null,
    executionSymbol: plan.executionSymbol ?? null,
    trailing:
      record(plan.trailing).rule ??
      (record(plan.trailing).enabled ? "Dynamic" : "Off"),
    expiresAt: row.expires_at ?? null,
    opportunityId: row.id,
    strategy: `Zerion deterministic calibrated ${String(plan.setupKey ?? "structure-momentum")}`,
    basis: [
      row.reason,
      `Quality ${quality}/100`,
      plan.probability != null
        ? `Calibrated probability ${plan.probability}% (n=${plan.probabilitySample ?? 0})`
        : `Probability collecting (n=${plan.probabilitySample ?? 0})`,
      `Suggested risk to reward 1:3`,
    ].filter(Boolean),
    invalidation: plan.invalidation ?? null,
    continuouslyRevalidated: true,
    scanCadenceSeconds: 60,
  };
}
function opportunityNotification(row: Row) {
  const analysis = record(row.analysis),
    plan = record(analysis.tradePlan);
  const quality = Number(plan.qualityScore ?? row.confidence ?? 0);
  const probability =
    plan.probability == null
      ? `probability collecting · n=${Number(plan.probabilitySample ?? 0)}`
      : `calibrated probability ${Number(plan.probability)}% · n=${Number(plan.probabilitySample ?? 0)}`;
  return {
    id: `opportunity:${String(row.id)}`,
    owner_id: null,
    opportunity_id: row.id,
    kind: "agent-opportunity",
    title: `${String(row.symbol)} ${String(row.direction).toUpperCase()} opportunity`,
    body: `Entry ${plan.entry} · SL ${plan.stopLoss} · Target ${Array.isArray(plan.targets) ? plan.targets[0] : "—"} · ${probability}`,
    priority: quality >= 80 ? "high" : "normal",
    action_url: "/dashboard/notifications",
    event_key: `agent-opportunity-${String(row.id)}`,
    event_data: eventData(row, analysis, plan, quality),
    read_at: null,
    created_at: String(
      row.generated_at ?? row.updated_at ?? new Date().toISOString(),
    ),
  } as Row;
}

export async function GET() {
  try {
    const user = await currentUser(),
      now = new Date().toISOString();
    const [persisted, opportunities] = await Promise.all([
      select(
        "user_notifications",
        `owner_id=eq.${user.id}&order=created_at.desc&limit=100`,
      ),
      select(
        "agent_opportunities",
        `status=eq.active&expires_at=gt.${encodeURIComponent(now)}&order=generated_at.desc&limit=20`,
      ),
    ]);

    const strongest = opportunities
      .filter((o) => eligible(o, true) && verifiedSetup(o.analysis))
      .map((row) => {
        const analysis = record(row.analysis),
          plan = record(analysis.tradePlan);
        return {
          row,
          quality: Number(plan.qualityScore ?? row.confidence ?? 0),
          riskReward: Number(plan.riskReward ?? 0),
        };
      })
      .filter(
        ({ row, quality, riskReward }) =>
          Number(row.confidence) >= 70 && quality >= 74 && riskReward >= 3,
      )

      .slice(0, 12);

    // Reads never create alerts. Reconcile the latest active plan with the saved read state.
    const existing = new Map(
      persisted
        .filter((r) => r.opportunity_id)
        .map((r) => [String(r.opportunity_id), r]),
    );
    const [estimates, receipts] = await Promise.all([
      sizes(strongest.map((x) => x.row)).catch(() => new Map()),
      strongest.length
        ? select(
            "zerion_idea_receipts",
            `owner_id=eq.${user.id}&opportunity_id=in.(${strongest.map((x) => x.row.id).join(",")})&select=opportunity_id,read_at`,
          )
        : Promise.resolve([]),
    ]);
    const ideas = strongest.map(({ row }) => {
      const saved = existing.get(String(row.id)),
        next = opportunityNotification(row);
      const size = estimates.get(String(row.id));
      if (size)
        next.event_data = {
          ...record(next.event_data),
          quantity: size.quantity,
        };
      return {
        ...next,
        id: saved?.id ?? next.id,
        read_at:
          saved?.read_at ??
          receipts.find((x) => x.opportunity_id === row.id)?.read_at ??
          null,
      };
    });
    const watching = (await developing())
      .filter((d) => !opportunities.some((r) => r.id === d.opportunity_id))
      .map((d) => ({
        id: "watch:" + d.opportunity_id,
        kind: "market-alert",
        title: d.symbol + " · 1:3 watch only",
        body:
          "Unverified " +
          d.side +
          " scenario · Entry " +
          d.entry_price +
          " · Stop " +
          d.stop_loss +
          " · Target " +
          d.target_price,
        created_at: d.generated_at,
        event_data: {
          expiresAt: new Date(
            Date.parse(String(d.generated_at)) + 600000,
          ).toISOString(),
        },
        read_at: null,
      }));
    const notifications = dedupe([
      ...watching,
      ...ideas,
      ...persisted.filter((r) => !r.opportunity_id),
    ])
      .sort(
        (a, b) =>
          Date.parse(String(b.created_at)) - Date.parse(String(a.created_at)),
      )
      .slice(0, 100);
    return ok({ notifications });
  } catch {
    return fail("INBOX_UNAVAILABLE", "Please refresh your inbox.", 503);
  }
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const markIdeas = (idea: string | null) =>
  supabaseRest("rpc/zerion_mark_ideas", {
    method: "POST",
    body: JSON.stringify({ idea }),
  });

export async function PATCH(request: Request) {
  try {
    const user = await currentUser();
    const body = (await request.json().catch(() => null)) as {
      id?: string;
      all?: boolean;
    } | null;
    const now = new Date().toISOString();
    if (body?.all === true) {
      await update(
        "user_notifications",
        `owner_id=eq.${user.id}&read_at=is.null`,
        { read_at: now },
      );
      await markIdeas(null);
      return ok({ updated: true, all: true });
    }
    if (typeof body?.id !== "string")
      return fail("VALIDATION_ERROR", "Notification id is required", 400);
    if (body.id.startsWith("opportunity:")) {
      const opportunityId = body.id.slice("opportunity:".length);
      if (!uuid.test(opportunityId))
        return fail("VALIDATION_ERROR", "Opportunity id is required", 400);
      await update(
        "user_notifications",
        `owner_id=eq.${user.id}&opportunity_id=eq.${encodeURIComponent(opportunityId)}`,
        { read_at: now },
      );
      await markIdeas(opportunityId);
      return ok({ updated: true, opportunityId });
    }
    if (!uuid.test(body.id))
      return fail("VALIDATION_ERROR", "Invalid notification id", 400);
    await update(
      "user_notifications",
      `id=eq.${encodeURIComponent(body.id)}&owner_id=eq.${user.id}`,
      { read_at: now },
    );
    return ok({ updated: true });
  } catch {
    return fail(
      "NOTIFICATION_UPDATE_FAILED",
      "Unable to update notification",
      503,
    );
  }
}
