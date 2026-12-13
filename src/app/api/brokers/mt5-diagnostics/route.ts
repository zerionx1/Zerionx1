import { probeMt5BridgeHealth } from "@/lib/brokers/mt5-health";
import { currentUser,select } from "@/lib/supabase/rest";
import { ok,fail } from "@/lib/security/api-response";
export async function GET(){
 try{const user=await currentUser();const saved=(await select("broker_connections",`owner_id=eq.${user.id}&broker_key=eq.exness-mt5&order=updated_at.desc&limit=1`))[0];const bridge=await probeMt5BridgeHealth();
 return ok({ready:bridge.workerReachable===true,savedConnection:{exists:Boolean(saved),status:saved?.status??"missing"},message:bridge.workerReachable?"Account verification available":"Account verification temporarily unavailable"});
 }catch{return fail("CONNECTION_UNAVAILABLE","Unable to verify the account connection",503)}
}
