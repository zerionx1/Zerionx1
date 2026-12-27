import {adminSelect} from "@/lib/supabase/admin-rest";
import {reversals} from "@/lib/agents/reversal";
import { runZerionScan } from "@/lib/agents/orchestrator";
import { persistDevelopingSetups } from "@/lib/agents/developing-store";
import { persistScanOpportunities } from "@/lib/agents/opportunity-store";
import { resolveScanUniverse } from "@/lib/agents/scan-universe";
import { dispatchOpportunityNotifications } from "@/lib/notifications/opportunity-dispatch";
import { fail, ok } from "@/lib/security/api-response";
import { currentUser } from "@/lib/supabase/rest";

export async function POST() {
  try {
    await currentUser();
    const symbols = await resolveScanUniverse();
    const scan = await runZerionScan(symbols);
    const [persisted, developing] = await Promise.all([
      persistScanOpportunities(scan),
      persistDevelopingSetups(scan),
    ]);
    const delivery = await dispatchOpportunityNotifications(persisted);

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
