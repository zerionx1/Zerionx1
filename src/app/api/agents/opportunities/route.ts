import { developing } from "@/lib/agents/watchlist";
import { measured } from "@/lib/observability/route-metrics";
import { verifiedSetup } from "@/lib/agents/high-probability";
import { eligible } from "@/lib/agents/eligible";
import { adminSelect } from "@/lib/supabase/admin-rest";
import { sizes } from "@/lib/agents/sizing";
import { currentUser, select } from "@/lib/supabase/rest";
import { fail, ok } from "@/lib/security/api-response";

async function handleGET(request: Request) {
  try {
    const user = await currentUser();
    const now = new Date().toISOString();
    const all = await select(
      "agent_opportunities",
      `status=eq.active&expires_at=gt.${encodeURIComponent(now)}&order=generated_at.desc&limit=100`,
    );
    const paper = new URL(request.url).searchParams.get("mode") === "paper";
    const reserved = new Set<string>();
    if (paper && all.length) {
      const [positions, watches] = await Promise.all([
        adminSelect(
          "paper_positions",
          "owner_id=eq." + user.id + "&quantity=neq.0&select=instrument_id",
        ),
        adminSelect(
          "paper_retests",
          "owner_id=eq." +
            user.id +
            "&state=eq.waiting&select=instrument,idea_id",
        ),
      ]);
      for (const p of positions) reserved.add(String(p.instrument_id));
      for (const w of watches) reserved.add(String(w.instrument));
    }
    const strict = true;
    const rows = all.filter(
      (r) =>
        eligible(r, strict) &&
        verifiedSetup(r.analysis) &&
        !reserved.has(
          String(
            (r.analysis as { tradePlan: { instrumentId: string } }).tradePlan
              .instrumentId,
          ),
        ),
    );
    const health = await adminSelect(
      "zerion_scan_health",
      "select=source,scanned_at,symbols,quotes,published&order=scanned_at.desc",
    ).catch(() => []);
    const estimates = paper
      ? await sizes(rows).catch(() => new Map())
      : new Map();
    return ok({
      health,
      watching: (await developing()).filter(
        (d) => !rows.some((r) => r.id === d.opportunity_id),
      ),
      opportunities: rows.map((r) => ({
        ...r,
        sizing: estimates.get(String(r.id)) ?? null,
      })),
    });
  } catch (error) {
    return fail(
      "OPPORTUNITIES_READ_FAILED",
      error instanceof Error ? error.message : "Unable to load opportunities",
      400,
    );
  }
}

export const GET = measured("agents/opportunities.get", handleGET);
