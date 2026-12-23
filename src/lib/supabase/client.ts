import {createClient} from "@supabase/supabase-js";
let browserClient:ReturnType<typeof createClient>|undefined;
export function createBrowserSupabaseClient(){const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;if(!url||!key)throw new Error("Authentication configuration unavailable");browserClient??=createClient(url,key,{auth:{flowType:"pkce",persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:"zerion-x1-auth"}});return browserClient;}
