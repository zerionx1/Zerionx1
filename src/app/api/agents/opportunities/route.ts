import {passesHistoryFilter} from "@/lib/agents/high-probability";
import {sizes} from "@/lib/agents/sizing";
import { currentUser, select } from "@/lib/supabase/rest";
import { fail, ok } from "@/lib/security/api-response";

export async function GET(request:Request) {
  try {
    await currentUser();
    const now = new Date().toISOString();
    const all = await select(
      "agent_opportunities",
      `status=eq.active&expires_at=gt.${encodeURIComponent(now)}&order=confidence.desc&limit=100`,
    );
    const rows=all.filter(r=>passesHistoryFilter(r.analysis));
    const estimates=new URL(request.url).searchParams.get("mode")==="paper"?await sizes(rows).catch(()=>new Map()):new Map();
    return ok({ opportunities: rows.map(r=>({...r,sizing:estimates.get(String(r.id))??null})) });
  } catch (error) {
    return fail(
      "OPPORTUNITIES_READ_FAILED",
      error instanceof Error ? error.message : "Unable to load opportunities",
      400,
    );
  }
}
