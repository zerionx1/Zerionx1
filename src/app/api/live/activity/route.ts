import { currentUser, select } from "@/lib/supabase/rest";
import { ok } from "@/lib/security/api-response";
export async function GET(){const user=await currentUser();const[proposals,lifecycle]=await Promise.all([select("trade_proposals",`owner_id=eq.${user.id}&order=created_at.desc&limit=150`),select("broker_lifecycle_state",`owner_id=eq.${user.id}&order=last_seen_at.desc&limit=200`)]);return ok({proposals,lifecycle,loadedAt:new Date().toISOString()})}
