import {scanPractice} from "@/lib/brokers/oanda-store";
import { adminRest } from "@/lib/supabase/admin-rest";
import { supervisePaper, applyWindows } from "@/lib/paper/supervisor";
import { measured } from "@/lib/observability/route-metrics";
import { runZerionScan } from "@/lib/agents/orchestrator";
import { persistDevelopingSetups } from "@/lib/agents/developing-store";
import { persistScanOpportunities } from "@/lib/agents/opportunity-store";
import { resolveScanUniverse } from "@/lib/agents/scan-universe";
import { recordScan, drainAlerts } from "@/lib/agents/scan-health";
import { after } from "next/server";
import { fail, ok } from "@/lib/security/api-response";

function allowed(request: Request) {
  return [process.env.CRON_SECRET, process.env.ZERION_SCAN_TOKEN].some(
    (secret) =>
      !!secret && request.headers.get("authorization") === `Bearer ${secret}`,
  );
}
async function run(request: Request) {
  if (!allowed(request))
    return fail("UNAUTHORIZED", "Cron authorization required", 401);
  after(async () => {
    await adminRest("rpc/notify_live_review", {
      method: "POST",
      body: "{}",
    }).catch(() => console.warn("review_retry"));
  });
  after(async()=>{await scanPractice().catch(()=>console.warn("oanda_scan_unavailable"))});
  const protection = supervisePaper().catch(() =>
    console.warn("paper_guard_retry"),
  );
  after(async () => {
    await protection;
  });
  try {
    const symbols = await resolveScanUniverse();
    const scan = await runZerionScan(symbols);
    const [persisted, developing] = await Promise.all([
      persistScanOpportunities(scan),
      persistDevelopingSetups(scan),
    ]);
    after(async () => {
      await applyWindows(persisted);
    });
    await recordScan("scheduled", scan, symbols.length, persisted.length).catch(
      () => console.warn('{"event":"scan_health_unavailable"}'),
    );
    after(async () => {
      try {
        await drainAlerts();
      } catch {
        console.warn('{"event":"alert_delivery_deferred"}');
      }
    });
    const delivery = { queued: persisted.length };
    return ok({
      ...scan,
      scannedSymbols: symbols.length,
      quotesReceived: scan.candidates.length,
      qualifiedCount: scan.candidates.filter(
        (c) =>
          c.direction !== "neutral" &&
          c.confidence >= 70 &&
          Number(c.tradePlan?.qualityScore ?? 0) >= 74 &&
          Number(c.tradePlan?.riskReward ?? 0) >= 3,
      ).length,
      developingCount: developing.length,
      persistedCount: persisted.length,
      delivery,
      executionPolicy: "user-approval-required",
      scanCadenceSeconds: 60,
      signalPolicy: "qualified-plus-developing-multi-market-lifecycle",
    });
  } catch (error) {
    return fail(
      "MARKET_SCAN_FAILED",
      error instanceof Error ? error.message : "Market scan failed",
      500,
    );
  }
}
export const GET = measured("automation/scan.get", run);
export const POST = measured("automation/scan.post", run);
