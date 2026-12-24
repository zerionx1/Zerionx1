import { getServerSession } from "@/lib/supabase/server-auth";
import { internalForexEnabled, readInternalForexAccount } from "@/lib/forex-paper/service";
import { fail, ok } from "@/lib/security/api-response";

export async function GET(){
  if(!(await getServerSession()))return fail("AUTH_REQUIRED","Sign in to view internal paper positions.",401);
  if(!internalForexEnabled())return ok({state:"disabled",positions:[]});
  try{
    const account=await readInternalForexAccount();
    return account.state==="ready"?ok({state:"ready",positions:account.positions}):ok({state:account.state,positions:[]});
  }catch{return fail("INTERNAL_FOREX_UNAVAILABLE","Internal paper positions unavailable.",503);}
}
