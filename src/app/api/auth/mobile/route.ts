import {ACCOUNT_CONSENT_VERSION} from "@/lib/auth/account-consent";
export function GET(){
 return Response.json({url:process.env.NEXT_PUBLIC_SUPABASE_URL,key:process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,version:ACCOUNT_CONSENT_VERSION,stream:process.env.NEXT_PUBLIC_ZERION_REALTIME_URL??""});
}
