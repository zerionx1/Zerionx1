import { getServerSession } from "@/lib/supabase/server-auth";
import { forexDemoEnabled, readForexDemo } from "@/lib/market-data/providers/biquote/demo-service";
import { ok, fail } from "@/lib/security/api-response";

export async function GET() {
  if (!(await getServerSession())) return fail("AUTH_REQUIRED", "Sign in to view virtual Forex positions.", 401);
  if (!forexDemoEnabled()) return ok({ state: "disabled", positions: [] });
  try {
    const demo = await readForexDemo();
    return demo.state === "ready"
      ? ok({ state: "ready", positions: demo.positions })
      : ok({ state: demo.state, positions: [] });
  } catch {
    return fail("FOREX_PAPER_UNAVAILABLE", "Virtual Forex positions are unavailable.", 503);
  }
}
