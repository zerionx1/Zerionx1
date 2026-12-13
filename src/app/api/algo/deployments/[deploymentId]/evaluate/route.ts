import {currentUser,select} from "@/lib/supabase/rest";
import {runScheduledSignal} from "@/lib/strategy/signal-scheduler";
import {fail,ok} from "@/lib/security/api-response";
export async function POST(_:Request,{params}:{params:Promise<{deploymentId:string}>}){
 const user=await currentUser(),{deploymentId}=await params;
 const d=(await select("algo_deployments",`owner_id=eq.${user.id}&id=eq.${encodeURIComponent(deploymentId)}&limit=1`))[0];
 if(!d)return fail("NOT_FOUND","Deployment not found",404);
 if(d.status!=="active"||d.mode!=="paper")return ok({skipped:true,previewOnly:true});
 try{return ok(await runScheduledSignal(user.id,deploymentId));}catch{return fail("STRATEGY_WORKER_UNAVAILABLE","Strategy preview temporarily unavailable",503)}
}
