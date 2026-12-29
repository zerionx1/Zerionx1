import { AuthenticationRequiredError, currentUser } from "@/lib/supabase/rest";
import { adminRest, adminSelect } from "@/lib/supabase/admin-rest";
import { fail, ok } from "@/lib/security/api-response";
import { paperStore } from "@/lib/paper/paper-store";
import { hasPermission } from "@/lib/auth/permissions";
import {
  EntryBlockedError,
  assertNewEntryAllowed,
} from "@/lib/risk/entry-safety";
import { instruments } from "@/lib/paper/supervisor";
import { randomUUID } from "node:crypto";
async function readWatch() {
  const { id } = await currentUser();
  const [w, rows] = await Promise.all([
    adminSelect("paper_windows", "owner_id=eq." + id),
    adminSelect(
      "paper_retests",
      "owner_id=eq." + id + "&order=created_at.desc&limit=100",
    ),
  ]);
  return ok({ window: w[0] ?? null, rows });
}
async function changeWatch(request: Request) {
  const user = await currentUser(),
    b = await request.json().catch(() => null);
  if (!b || b.mode !== "paper" || !hasPermission(user.role, "paper.trade"))
    return fail("MODE", "Paper trading only.", 403);
  const filter = "?owner_id=eq." + user.id;
  if (b.action === "cancel" && /^[0-9a-f-]{36}$/.test(b.id)) {
    const rows = await adminRest<unknown[]>(
      "paper_retests" + filter + "&id=eq." + b.id + "&state=eq.waiting",
      { method: "PATCH", body: JSON.stringify({ state: "cancelled" }) },
    );
    return rows.length
      ? ok({ cancelled: true })
      : fail("CHANGED", "Order changed. Refresh orders.", 409);
  }
  if (b.action === "stop") {
    await adminRest("paper_windows" + filter, {
      method: "PATCH",
      body: JSON.stringify({ active: false }),
    });
    await adminRest(
      "paper_retests" + filter + "&window_id=not.is.null&state=eq.waiting",
      { method: "PATCH", body: JSON.stringify({ state: "cancelled" }) },
    );
    return ok({ active: false });
  }
  if (
    b.action !== "start" ||
    b.confirmed !== true ||
    !instruments.includes(b.instrument) ||
    ![b.capital, b.loss, b.profit, b.trades, b.start, b.end].every(
      (n) => Number.isFinite(n) && n > 0,
    ) ||
    !Number.isInteger(b.trades) ||
    b.trades > 100 ||
    b.loss > b.capital ||
    b.start < Date.now() - 60000 ||
    b.end <= Math.max(b.start, Date.now()) ||
    b.end - b.start > 86400000 ||
    b.start > Date.now() + 30 * 86400000
  )
    return fail(
      "LIMITS",
      "Choose one supported instrument, a future window of up to 24 hours and positive limits.",
      422,
    );
  await assertNewEntryAllowed("paper");
  const a = await paperStore.getAccount();
  if (b.capital > a.equity || a.currency !== "INR")
    return fail("CAPITAL", "Check your available INR equity.", 422);
  await adminRest("paper_windows?on_conflict=owner_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({
      owner_id: user.id,
      id: randomUUID(),
      account_id: a.id,
      instrument: b.instrument,
      capital: b.capital,
      loss_cap: b.loss,
      profit_cap: b.profit,
      trades: b.trades,
      starts_at: new Date(b.start).toISOString(),
      ends_at: new Date(b.end).toISOString(),
      active: true,
      created_at: new Date().toISOString(),
    }),
  });
  return ok({ active: true });
}

async function safeWatch(action: () => Promise<Response>) {
  try {
    return await action();
  } catch (e) {
    if (e instanceof AuthenticationRequiredError)
      return fail("AUTH", "Sign in to access your Paper orders.", 401);
    if (e instanceof EntryBlockedError) return fail("BLOCKED", e.message, 423);
    return fail(
      "WATCH",
      "Schedule unavailable. Refresh orders before retrying.",
      503,
    );
  }
}
export function GET() {
  return safeWatch(readWatch);
}
export function POST(request: Request) {
  return safeWatch(() => changeWatch(request));
}
