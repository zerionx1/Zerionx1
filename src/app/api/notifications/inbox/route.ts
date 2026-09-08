import { currentUser, insert, select, update } from "@/lib/supabase/rest";
import { fail, ok } from "@/lib/security/api-response";

type Row = Record<string, unknown>;
const record = (v: unknown): Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};

function isFeedNoise(row: Row) {
  const kind = String(row.kind ?? "").toLowerCase();
  const title = String(row.title ?? "").toLowerCase();
  const body = String(row.body ?? "").toLowerCase();
  return kind === "market-feed-status" || kind === "feed-status" || title.includes("market feed disconnected") || body.includes("stopped receiving fresh provider ticks");
}
function stableKey(row: Row) {
  return String(row.event_key ?? row.opportunity_id ?? `${row.kind}:${row.title}:${row.body}`);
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
  const entry = Number(plan.entry ?? row.price), stopLoss = Number(plan.stopLoss);
  const riskDistance = Math.abs(entry - stopLoss);
  const calculatedTarget = Number.isFinite(entry) && Number.isFinite(stopLoss) && riskDistance > 0 && (side === "buy" || side === "sell")
    ? (side === "buy" ? entry + riskDistance * 3 : entry - riskDistance * 3)
    : null;
  const exactTarget = calculatedTarget != null && calculatedTarget > 0 ? calculatedTarget : null;
  return {
    symbol: row.symbol, market: row.market, direction: row.direction,
    setupScore: row.confidence, qualityScore: quality,
    probability: plan.probability ?? null, probabilityLow: plan.probabilityLow ?? null, probabilityHigh: plan.probabilityHigh ?? null,
    probabilitySample: plan.probabilitySample ?? 0, probabilityState: plan.probabilityState ?? "collecting",
    validationState: validation.calibrated ? "calibrated" : "collecting", observedWinRate: validation.winRate ?? null, validationSample: validation.sampleSize ?? 0,
    entry: plan.entry ?? row.price ?? null, quantity: null, stopLoss: plan.stopLoss ?? null, target: exactTarget,
    support: plan.support ?? null, resistance: plan.resistance ?? null, maxRisk: plan.maxLossPercent ?? null, riskReward: exactTarget != null && exactTarget > 0 ? 3 : null,
    instrumentId: plan.instrumentId ?? null, executionSymbol: plan.executionSymbol ?? null,
    trailing: record(plan.trailing).rule ?? (record(plan.trailing).enabled ? "Dynamic" : "Off"), expiresAt: row.expires_at ?? null,
    opportunityId: row.id, strategy: `Zerion deterministic calibrated ${String(plan.setupKey ?? "structure-momentum")}`,
    basis: [row.reason, `Quality ${quality}/100`, plan.probability != null ? `Calibrated probability ${plan.probability}% (n=${plan.probabilitySample ?? 0})` : `Probability collecting (n=${plan.probabilitySample ?? 0})`, `1:3 locked system R:R`].filter(Boolean),
    invalidation: plan.invalidation ?? null, continuouslyRevalidated: true, scanCadenceSeconds: 30,
  };
}
function opportunityNotification(row: Row) {
  const analysis = record(row.analysis), plan = record(analysis.tradePlan);
  const quality = Number(plan.qualityScore ?? row.confidence ?? 0);
  const probability = plan.probability == null ? `probability collecting · n=${Number(plan.probabilitySample ?? 0)}` : `calibrated probability ${Number(plan.probability)}% · n=${Number(plan.probabilitySample ?? 0)}`;
  return {
    id: `opportunity:${String(row.id)}`, owner_id: null, opportunity_id: row.id, kind: "agent-opportunity",
    title: `${String(row.symbol)} ${String(row.direction).toUpperCase()} opportunity`,
    body: `Quality ${quality}/100 · ${probability} · ${String(row.reason ?? "Qualified Zerion setup")}`,
    priority: quality >= 80 ? "high" : "normal", action_url: "/dashboard/notifications",
    event_key: `agent-opportunity-${String(row.id)}`, event_data: eventData(row, analysis, plan, quality), read_at: null,
    created_at: String(row.generated_at ?? row.updated_at ?? new Date().toISOString()),
  } as Row;
}

export async function GET() {
  try {
    const user = await currentUser(), warnings: string[] = [], now = new Date().toISOString();
    let persisted: Row[] = [];
    try { persisted = await select("user_notifications", `owner_id=eq.${user.id}&order=created_at.desc&limit=100`); }
    catch (error) { warnings.push(error instanceof Error ? error.message : "notification read failed"); }

    let opportunities: Row[] = [];
    try { opportunities = await select("agent_opportunities", `status=eq.active&expires_at=gt.${encodeURIComponent(now)}&order=confidence.desc&limit=20`); }
    catch (error) { warnings.push(error instanceof Error ? error.message : "opportunity read failed"); }

    const strongest = opportunities.map((row) => {
      const analysis = record(row.analysis), plan = record(analysis.tradePlan);
      return { row, quality: Number(plan.qualityScore ?? row.confidence ?? 0), riskReward: Number(plan.riskReward ?? 0) };
    }).filter(({ row, quality, riskReward }) => Number(row.confidence) >= 70 && quality >= 74 && riskReward >= 3)
      .sort((a, b) => b.quality - a.quality).slice(0, 12);

    const existing = new Map(persisted.filter((r) => r.opportunity_id).map((r) => [String(r.opportunity_id), r]));
    for (const { row } of strongest) {
      const next = opportunityNotification(row), old = existing.get(String(row.id));
      try {
        if (old?.id) {
          await update("user_notifications", `id=eq.${encodeURIComponent(String(old.id))}&owner_id=eq.${user.id}`, {
            title: next.title, body: next.body, priority: next.priority, event_data: next.event_data, action_url: next.action_url,
          });
        } else {
          await insert("user_notifications", {
            owner_id: user.id, opportunity_id: row.id, kind: "agent-opportunity", title: next.title, body: next.body,
            priority: next.priority, action_url: next.action_url, event_key: next.event_key, event_data: next.event_data,
          });
        }
      } catch (error) { warnings.push(error instanceof Error ? error.message : "opportunity persist failed"); }
    }

    try { persisted = await select("user_notifications", `owner_id=eq.${user.id}&order=created_at.desc&limit=100`); } catch {}
    // Persisted rows MUST come first so the UI receives a real database id/read_at.
    // Synthetic opportunity rows are fallback only when persistence failed.
    const fallback = strongest.map(({ row }) => opportunityNotification(row));
    const notifications = dedupe([...persisted, ...fallback])
      .sort((a, b) => Date.parse(String(b.created_at ?? 0)) - Date.parse(String(a.created_at ?? 0))).slice(0, 100);
    return ok({ notifications, warnings });
  } catch (error) {
    return fail("NOTIFICATION_INBOX_FAILED", error instanceof Error ? error.message : "Unable to load notifications", 400);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await currentUser();
    const body = await request.json().catch(() => null) as { id?: string; all?: boolean } | null;
    const now = new Date().toISOString();
    if (body?.all === true) {
      await update("user_notifications", `owner_id=eq.${user.id}&read_at=is.null`, { read_at: now });
      return ok({ updated: true, all: true });
    }
    if (!body?.id) return fail("VALIDATION_ERROR", "Notification id is required", 400);
    if (body.id.startsWith("opportunity:")) {
      const opportunityId = body.id.slice("opportunity:".length);
      if (!opportunityId) return fail("VALIDATION_ERROR", "Opportunity id is required", 400);
      await update("user_notifications", `owner_id=eq.${user.id}&opportunity_id=eq.${encodeURIComponent(opportunityId)}`, { read_at: now });
      return ok({ updated: true, opportunityId });
    }
    await update("user_notifications", `id=eq.${encodeURIComponent(body.id)}&owner_id=eq.${user.id}`, { read_at: now });
    return ok({ updated: true });
  } catch (error) {
    return fail("NOTIFICATION_UPDATE_FAILED", error instanceof Error ? error.message : "Unable to update notification", 400);
  }
}
