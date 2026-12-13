import {timingSafeEqual} from "node:crypto";
import {runScheduledSignal} from "@/lib/strategy/signal-scheduler";
import {fail,ok} from "@/lib/security/api-response";
export const runtime="nodejs";
export const maxDuration=60;
function allowed(request:Request){
 const secret=process.env.CRON_SECRET?.trim();if(!secret)return false;
 const expected=Buffer.from("Bearer "+secret),actual=Buffer.from(request.headers.get("authorization")??"");
 return actual.length===expected.length&&timingSafeEqual(actual,expected);
}
export async function POST(request:Request){
 if(!allowed(request))return fail("UNAUTHORIZED","Worker authorization required",401);
 try{
  let claimed=0,recorded=0;
  for(let i=0;i<3;i++){const job=await runScheduledSignal();if(!job.claimed)break;claimed++;if(job.recorded)recorded++;}
  return ok({claimed,recorded,previewOnly:true});
 }catch{return fail("STRATEGY_WORKER_UNAVAILABLE","Strategy worker temporarily unavailable",503)}
}
