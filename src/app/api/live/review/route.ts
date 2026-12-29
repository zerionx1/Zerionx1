import { currentUser } from "@/lib/supabase/rest";
import { adminRest, adminSelect } from "@/lib/supabase/admin-rest";
import { hasPermission } from "@/lib/auth/permissions";
import { fail, ok } from "@/lib/security/api-response";
import { randomUUID } from "node:crypto";
export async function GET() {
  const user = await currentUser().catch(() => null);
  if (!user) return fail("AUTH", "Sign in again.", 401);
  const rows = await adminSelect(
    "live_review_windows",
    "owner_id=eq." + user.id,
  ).catch(() => null);
  return rows
    ? ok({ window: rows[0] ?? null, automated: false })
    : fail("REVIEW", "Schedule unavailable.", 503);
}
export async function POST(req: Request) {
  const u = await currentUser().catch(() => null);
  if (!u) return fail("AUTH", "Sign in again.", 401);
  const b = await req.json().catch(() => null);
  if (!hasPermission(u.role, "live.trade") || b?.mode !== "live")
    return fail("MODE", "Select Real mode.", 403);
  try {
    if (b.action === "stop") {
      await adminRest("live_review_windows?owner_id=eq." + u.id, {
        method: "PATCH",
        body: JSON.stringify({ active: false }),
      });
      return ok({ active: false });
    }
    if (
      b.action !== "start" ||
      b.confirmed !== true ||
      b.reviewOnly !== true ||
      !["upstox:NSE_INDEX|Nifty 50", "upstox:NSE_INDEX|Nifty Bank"].includes(
        b.instrument,
      ) ||
      ![b.start, b.end, b.loss, b.capital, b.profit, b.trades].every(
        (x) => Number.isFinite(x) && x > 0,
      ) ||
      b.loss > b.capital ||
      b.trades > 100 ||
      !Number.isInteger(b.trades) ||
      b.start < Date.now() - 60000 ||
      b.end <= Math.max(Date.now(), b.start) ||
      b.end - b.start > 86400000 ||
      b.start > Date.now() + 30 * 86400000
    )
      return fail(
        "PLAN",
        "Choose a future review within 30 days lasting up to 24 hours and check limits.",
        422,
      );
    await adminRest("live_review_windows?on_conflict=owner_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        owner_id: u.id,
        id: randomUUID(),
        instrument: b.instrument,
        capital: b.capital,
        profit_cap: b.profit,
        loss_cap: b.loss,
        trades: b.trades,
        active: true,
        sent_at: null,
        starts_at: new Date(b.start).toISOString(),
        ends_at: new Date(b.end).toISOString(),
      }),
    });
    return ok({ active: true, automated: false });
  } catch {
    return fail(
      "REVIEW",
      "Schedule unavailable. Refresh before retrying.",
      503,
    );
  }
}
