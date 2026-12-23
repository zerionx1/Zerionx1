import {NextResponse} from "next/server";import {createClient} from "@supabase/supabase-js";
import {authCookieName,verifiedSupabaseUser,verifySupabaseToken} from "@/lib/supabase/server-auth";import {recordedAccountConsent,validAccountConsent} from "@/lib/auth/account-consent";
export async function POST(request:Request){try{
 const origin=request.headers.get("origin");if(origin&&origin!==new URL(request.url).origin)return NextResponse.json({error:"Invalid origin"},{status:403});
 const body=await request.json().catch(()=>null) as {accessToken?:unknown;consent?:unknown}|null;const token=typeof body?.accessToken==="string"?body.accessToken:"";if(!token)return NextResponse.json({error:"Missing access token"},{status:400});
 const user=await verifiedSupabaseUser(token);if(!user)return NextResponse.json({error:"Invalid session"},{status:401});
 if(!recordedAccountConsent(user.app_metadata?.zerion_account_consent)){
 if(!validAccountConsent(body?.consent))return NextResponse.json({error:"Account consent required"},{status:403});
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!key)return NextResponse.json({error:"Account consent service unavailable"},{status:503});
 const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});const {error}=await admin.auth.admin.updateUserById(user.id,{app_metadata:{zerion_account_consent:{version:body.consent.version,adult:true,policies:true,acceptedAt:new Date().toISOString()}}});if(error)return NextResponse.json({error:"Unable to record account consent"},{status:503});
 }
 const session=await verifySupabaseToken(token);if(!session)return NextResponse.json({error:"Session not ready"},{status:401});const response=NextResponse.json({authenticated:true,user:session.user});response.cookies.set(authCookieName,token,{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:60*60});return response;
 }catch{return NextResponse.json({error:"Authentication temporarily unavailable"},{status:503});}}
export async function DELETE(){const response=NextResponse.json({authenticated:false});response.cookies.set(authCookieName,"",{httpOnly:true,secure:process.env.NODE_ENV==="production",sameSite:"lax",path:"/",maxAge:0});return response;}
