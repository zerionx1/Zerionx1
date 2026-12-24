import "server-only";
import {SignJWT,importPKCS8} from "jose";
const audience="https://oauth2.googleapis.com/token";
let cache:{token:string;expires:number}|undefined;
export function firebaseConfig(){
 const config={apiKey:process.env.FIREBASE_WEB_API_KEY,appId:process.env.FIREBASE_APP_ID,projectId:process.env.FIREBASE_PROJECT_ID,messagingSenderId:process.env.FIREBASE_SENDER_ID};
 const vapidKey=process.env.FIREBASE_WEB_VAPID_PUBLIC_KEY;
 return Object.values(config).every(Boolean)&&vapidKey&&process.env.FIREBASE_CLIENT_EMAIL&&process.env.FIREBASE_PRIVATE_KEY?{config,vapidKey}:null;
}
async function googleAccess(){
 if(cache&&cache.expires>Date.now()+60000)return cache.token;
 const key=await importPKCS8(process.env.FIREBASE_PRIVATE_KEY!.replace(/\\n/g,"\n"),"RS256");
 const assertion=await new SignJWT({scope:"https://www.googleapis.com/auth/firebase.messaging"}).setProtectedHeader({alg:"RS256"}).setIssuer(process.env.FIREBASE_CLIENT_EMAIL!).setAudience(audience).setIssuedAt().setExpirationTime("55m").sign(key);
 const response=await fetch(audience,{method:"POST",cache:"no-store",signal:AbortSignal.timeout(4500),body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion})});
 if(!response.ok)throw Error("Push authorization unavailable");
 const data=await response.json();
 if(!data.access_token)throw Error("Push authorization unavailable");
 cache={token:data.access_token,expires:Date.now()+Number(data.expires_in)*1000};
 return cache.token;
}
export async function sendFirebase(token:string,data:Record<string,string>){
 const settings=firebaseConfig();
 if(!settings)throw Error("Firebase unavailable");
 const access=await googleAccess();
 const result=await fetch("https://fcm.googleapis.com/v1/projects/"+encodeURIComponent(settings.config.projectId!)+"/messages:send",{
  method:"POST",cache:"no-store",signal:AbortSignal.timeout(5000),
  headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},
  body:JSON.stringify({message:{token,data,webpush:{headers:{TTL:"180",Urgency:"high"}}}})
 });
 if(result.status===401)cache=undefined;
 if(!result.ok){
  const body=await result.json().catch(()=>null);
  const gone=body?.error?.details?.some((detail:{errorCode?:string})=>detail.errorCode==="UNREGISTERED");
  throw Object.assign(Error("Push delivery failed"),{statusCode:gone?410:result.status===404?503:result.status});
 }
}
