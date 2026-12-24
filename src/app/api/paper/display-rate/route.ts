import {getServerSession} from "@/lib/supabase/server-auth";
import {readPaperUsdInr} from "@/lib/forex-paper/display-rate";
import {ok,fail} from "@/lib/security/api-response";
export async function GET(){
  if(!(await getServerSession()))return fail("AUTH_REQUIRED","Sign in to view paper currency conversion.",401);
  return ok(await readPaperUsdInr());
}
