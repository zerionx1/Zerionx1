import "server-only";
import { currentUser, select, supabaseRest } from "@/lib/supabase/rest";
import type { KillSwitchState } from "@/types/risk";

export async function getKillSwitch(): Promise<KillSwitchState> {
 const user=await currentUser();
 const rows=await select("trading_kill_switches",`owner_id=eq.${encodeURIComponent(user.id)}&select=enabled,enabled_at&limit=1`);
 const row=rows[0],enabled=row?.enabled===true;
 return {enabled,scope:"account",reason:enabled?"New entries paused":"",enabledAt:enabled?String(row.enabled_at??""):undefined};
}

export async function setKillSwitch(next:Pick<KillSwitchState,"enabled">):Promise<KillSwitchState> {
 const user=await currentUser(),now=new Date().toISOString();
 await supabaseRest("trading_kill_switches?on_conflict=owner_id",{
   method:"POST",headers:{Prefer:"resolution=merge-duplicates,return=minimal"},
   body:JSON.stringify({owner_id:user.id,enabled:next.enabled,enabled_at:next.enabled?now:null,updated_at:now})
 });
 return getKillSwitch();
}
