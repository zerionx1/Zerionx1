import {measured} from "@/lib/observability/route-metrics";
import {rateLimit} from "@/lib/security/rate-limit";
import {adminSelect} from "@/lib/supabase/admin-rest";
import {reversals} from "@/lib/agents/reversal";
import { runZerionScan } from "@/lib/agents/orchestrator";
import { persistDevelopingSetups } from "@/lib/agents/developing-store";
import { persistScanOpportunities } from "@/lib/agents/opportunity-store";
import { resolveScanUniverse } from "@/lib/agents/scan-universe";
import {recordScan,drainAlerts} from "@/lib/agents/scan-health";
import {after} from "next/server";
import { fail, ok } from "@/lib/security/api-response";
import { currentUser } from "@/lib/supabase/rest";

async function handlePOST() {
  try {
    const user=await currentUser();
    if(!rateLimit("scan:"+user.id,3).allowed)return fail("LIMIT","Please wait before scanning again.",429);
    const symbols = await resolveScanUniverse();
    const scan = await runZerionScan(symbols);
    const [persisted, developing] = await Promise.all([
      persistScanOpportunities(scan),
      persistDevelopingSetups(scan),
    ]);
    await recordScan("manual",scan,symbols.length,persisted.length).catch(()=>console.warn('{"event":"scan_health_unavailable"}'));
    after(async()=>{try{await drainAlerts()}catch{console.warn('{"event":"alert_delivery_deferred"}')}})
    const delivery={queued:persisted.length};

    const open=await adminSelect("agent_opportunities","status=eq.active&select=id,symbol,direction,analysis&limit=100");
    return ok({
      warnings:reversals(open,scan.candidates),
      ideas:persisted.map(row=>({id:String(row.id),symbol:String(row.symbol)})),
      scannedAt: scan.scannedAt,
      scannedSymbols: symbols,
      quotesReceived: scan.candidates.length,
      qualifiedCount: scan.candidates.filter(
        (candidate) =>
          candidate.direction !== "neutral" &&
          candidate.confidence >= 70 &&
          Number(candidate.tradePlan?.qualityScore ?? 0) >= 74 &&
          Number(candidate.tradePlan?.riskReward ?? 0) >= 3,
      ).length,
      developingCount: developing.length,
      persistedCount: persisted.length,
      delivery,
      executionPolicy: "explicit-user-approval-required",
    });
  } catch (error) {
    return fail(
      "ZERION_SCAN_NOW_FAILED",
      error instanceof Error ? error.message : "Unable to run Zerion core scan",
      400,
    );
  }
}

export const POST=measured("agents/scan-now.post",handlePOST);
