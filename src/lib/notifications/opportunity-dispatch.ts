import {passesHistoryFilter} from "@/lib/agents/high-probability";
import "server-only";
import { getPlan } from "@/config/plans";
import { adminInsert, adminSelect } from "@/lib/supabase/admin-rest";
import { sendPushToUser } from "@/lib/notifications/web-push";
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
  for (const [ownerId, sub] of latest) {
    const planId = String(sub.plan_id ?? "free");
    for (const o of opportunities) {
      if(!passesHistoryFilter(o.analysis))continue;
      const market = String(o.market ?? "");
      if (!planAllowsMarket(planId, market)) continue;
      const opportunityId = String(o.id ?? "");
      if (!opportunityId) continue;
      const existing = await adminSelect(
        "user_notifications",
        `owner_id=eq.${ownerId}&opportunity_id=eq.${opportunityId}&limit=1`,
      );
      if (existing.length) continue;
      const symbol = String(o.symbol ?? "Market"),
        direction = String(o.direction ?? "watch"),
        side = direction.includes("short") ? "SHORT" : "LONG",
        p = planOf(o),
        prob =
          p.probabilityState==="calibrated" && p.probabilitySample>=40 && p.probability != null
            ? `Calibrated probability ${p.probability}% · n=${p.probabilitySample}`
            : `Sample size ${p.probabilitySample}`,
        planText =
          p.entry && p.stopLoss && p.targets.length
            ? `${side} · Entry ${p.entry} · SL ${p.stopLoss} · Suggested target ${p.targets[0]} · 1:${p.riskReward}`
            : `${side} setup`;
      await adminInsert(
        "user_notifications",
        {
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
        "return=minimal",
      );
      notifications++;
      const result = await sendPushToUser(ownerId, {
        title: `Trade idea · ${symbol} · ${side}`,
        body: `${planText} · ${prob} · Review required`,
        url: "/dashboard/notifications",
        tag: `zx-${opportunityId}`.slice(0, 32),
      });
      pushes += result.sent;
    }
  }
  return { users: latest.size, notifications, pushes };
}
