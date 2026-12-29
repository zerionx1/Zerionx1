import { adminSelect } from "@/lib/supabase/admin-rest";
// Shadow observations have no approval endpoint, even when they have a 3R target.
export async function developing() {
  const cutoff = encodeURIComponent(
    new Date(Date.now() - 600000).toISOString(),
  );
  return adminSelect(
    "signal_outcomes",
    "select=opportunity_id,symbol,side,entry_price,stop_loss,target_price,generated_at&outcome=eq.open&setup_key=like.retest-v2-*&generated_at=gt." +
      cutoff +
      "&order=generated_at.desc&limit=6",
  ).catch(() => []);
}
