import {verifiedSetup} from "./high-probability";
import { adminRest } from "@/lib/supabase/admin-rest";
import type { ZerionScanResult } from "./types";
import { dispatchOpportunityNotifications } from "@/lib/notifications/opportunity-dispatch";
export async function recordScan(
  source: "scheduled" | "manual",
  scan: ZerionScanResult,
  symbols: number,
  published: number,
) {
  const data = {
    source,
    scanned_at: scan.scannedAt,
    symbols,
    quotes: scan.candidates.length,
    published,
  };
  await adminRest("zerion_scan_health?on_conflict=source", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(data),
  });
}
export async function drainAlerts() {
  const ids = await adminRest<string[]>("rpc/take_idea_jobs", {
    method: "POST",
    body: "{}",
  });
  if (!ids.length) return { notifications: 0, pushes: 0, users: 0 };
  const group = "in.(" + ids.join(",") + ")";
  const rows = await adminRest<Record<string, unknown>[]>(
    "agent_opportunities?id=" +
      group +
      "&status=eq.active&expires_at=gt." +
      encodeURIComponent(new Date().toISOString()) +
      "&select=id,symbol,confidence,market,direction,analysis",
  );
  const delivery = await dispatchOpportunityNotifications(rows.filter(r=>verifiedSetup(r.analysis)));
  await adminRest("zerion_idea_queue?opportunity_id=" + group, {
    method: "DELETE",
    headers: { Prefer: "return=minimal" },
  });
  return delivery;
}
