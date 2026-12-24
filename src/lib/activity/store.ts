import "server-only";
import type { ActivityEvent, ActivityPage } from "@/types/activity";
import { currentUser } from "@/lib/supabase/rest";

// Short-lived navigation history only. Never retain authentication routes, URLs or session tokens.
const memory:ActivityEvent[]=[];
export async function appendActivity(event:ActivityEvent):Promise<void>{
  const {id:userId}=await currentUser();
  if(event.kind!=="navigation"||!event.route||!/^\/dashboard(?:\/[a-z-]+)*$/.test(event.route))return;
  const section=event.route.split("/")[2]||"home";
  memory.unshift({id:crypto.randomUUID(),userId,sessionId:"",kind:"navigation",
    action:section[0]!.toUpperCase()+section.slice(1).replaceAll("-"," "),
    occurredAt:new Date().toISOString(),metadata:{}});
  if(memory.length>1000)memory.length=1000;
}
export async function listActivity(limit=50):Promise<ActivityPage>{
  const {id}=await currentUser();
  return {items:memory.filter(item=>item.userId===id).slice(0,Math.min(limit,100))};
}
