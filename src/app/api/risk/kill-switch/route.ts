import { fail,ok } from "@/lib/security/api-response";
import { getKillSwitch,setKillSwitch } from "@/lib/risk/kill-switch-store";
export async function GET(){
 try{return ok({killSwitch:await getKillSwitch()})}catch{return fail("SAFETY_UNAVAILABLE","Unable to verify your safety settings. Try again.",503)}
}
export async function POST(request:Request){
 const body=await request.json().catch(()=>null);
 if(typeof body?.enabled!=="boolean")return fail("VALIDATION_ERROR","Choose whether to pause or resume new entries.",400);
 try{return ok({killSwitch:await setKillSwitch({enabled:body.enabled})})}catch{return fail("SAFETY_UNAVAILABLE","Unable to update safety settings. New entries remain unverified.",503)}
}
