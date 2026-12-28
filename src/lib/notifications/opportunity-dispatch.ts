import { eligible } from "@/lib/agents/eligible";
import "server-only";
import { getPlan } from "@/config/plans";
import { adminRest, adminSelect } from "@/lib/supabase/admin-rest";
import { loadAudience, sendPushToUser } from "@/lib/notifications/web-push";
import type { Plan } from "@/types/entitlements";
type Opportunity = Record<string, unknown>;
const rec = (v: unknown) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
function planAllowsMarket(planId: string, market: string) {
  try {
    const plan = getPlan(planId as Plan);
    return market === "india"
      ? plan.entitlements.markets.includes("india")
      : market === "crypto"
        ? plan.entitlements.markets.includes("crypto")
        : market === "forex"
          ? plan.entitlements.markets.includes("forex")
          : false;
  } catch {
    return false;
  }
}
function planOf(o: Opportunity) {
  const a = rec(o.analysis),
    p = rec(a.tradePlan),
    targets = Array.isArray(p.targets)
      ? p.targets.map(Number).filter(Number.isFinite)
      : [];
  return {
    entry: Number(p.entry ?? 0),
    stopLoss: Number(p.stopLoss ?? 0),
    targets,
    riskReward: Number(p.riskReward ?? 0),
    quality: Number(p.qualityScore ?? o.confidence ?? 0),
    probability: p.probability == null ? null : Number(p.probability),
    probabilitySample: Number(p.probabilitySample ?? 0),
    probabilityState: String(p.probabilityState ?? "collecting"),
  };
}
export async function dispatchOpportunityNotifications(
  opportunities: Opportunity[],
) {
  if (!opportunities.length) return { users: 0, notifications: 0, pushes: 0 };
  const subscriptions = await adminSelect(
      "subscriptions",
      "status=eq.active&select=owner_id,plan_id,expires_at,created_at&order=created_at.desc",
    ),
    latest = new Map<string, Record<string, unknown>>();
  for (const r of subscriptions) {
    const id = String(r.owner_id ?? "");
    if (!id || latest.has(id)) continue;
    const exp = r.expires_at ? Date.parse(String(r.expires_at)) : null;
    if (exp && exp <= Date.now()) continue;
    latest.set(id, r);
  }
  let notifications = 0,
    pushes = 0;
  const batch: {
    notice: Record<string, unknown>;
    payload: Parameters<typeof sendPushToUser>[1];
  }[] = [];
  for (const [ownerId, sub] of latest) {
    const planId = String(sub.plan_id ?? "free");
    for (const o of opportunities) {
      if (!eligible(o)) continue;
      const market = String(o.market ?? "");
      if (!planAllowsMarket(planId, market)) continue;
      const opportunityId = String(o.id ?? "");
      if (!opportunityId) continue;
      const symbol = String(o.symbol ?? "Market"),
        side =
          rec(rec(o.analysis).tradePlan).side === "sell" ? "SHORT" : "LONG",
        p = planOf(o),
        prob =
          p.probabilityState === "calibrated" &&
          p.probabilitySample >= 40 &&
          p.probability != null
            ? `Calibrated probability ${p.probability}% · n=${p.probabilitySample}`
            : `Sample size ${p.probabilitySample}`,
        planText =
          p.entry && p.stopLoss && p.targets.length
            ? `${side} · Entry ${p.entry} · SL ${p.stopLoss} · Suggested target ${p.targets[0]} · 1:${p.riskReward}`
            : `${side} setup`;
      batch.push({
        notice: {
          owner_id: ownerId,
          opportunity_id: opportunityId,
          kind: "agent-opportunity",
          title: `${symbol} ${side} opportunity`,
          body: `Quality ${p.quality}/100 · ${prob} · ${planText}`,
          priority: p.quality >= 80 ? "high" : "normal",
          event_data: {
            qualityScore: p.quality,
            probability: p.probability,
            probabilitySample: p.probabilitySample,
            probabilityState: p.probabilityState,
          },
        },
        payload: {
          title: `Trade idea · ${symbol} · ${side}`,
          body: `${planText} · ${prob} · Review required`,
          url: "/dashboard/notifications",
          tag: `zx-${opportunityId}`.slice(0, 32),
        },
      });
    }
  }
  // One insert, preferences query and device query per batch. Never send another
  // owner's payload to a device, even when recipients share a batch.
  for (let i = 0; i < batch.length; i += 48) {
    const part = batch.slice(i, i + 48);
    const audience = await loadAudience([
      ...new Set(part.map((b) => String(b.notice.owner_id))),
    ]);
    const saved = await adminRest<
      { owner_id: string; opportunity_id: string }[]
    >("rpc/zerion_idea_notices", {
      method: "POST",
      body: JSON.stringify({ items: part.map((b) => b.notice) }),
    });
    notifications += saved.length;
    for (let j = 0; j < saved.length; j += 8) {
      await Promise.all(
        saved.slice(j, j + 8).map(async (r) => {
          const item = part.find(
            (b) =>
              b.notice.owner_id === r.owner_id &&
              b.notice.opportunity_id === r.opportunity_id,
          );
          if (item) {
            const delivery = await sendPushToUser(
              r.owner_id,
              item.payload,
              audience,
            );
            pushes += delivery.sent;
          }
        }),
      );
    }
  }
  return { users: latest.size, notifications, pushes };
}
