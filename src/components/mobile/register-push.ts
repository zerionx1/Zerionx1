function decode(key:string){
 const raw=atob(key.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(key.length/4)*4,"="));
 return Uint8Array.from(raw,x=>x.charCodeAt(0))
}
export async function registerPush(){
 if(!("Notification" in window)||!("serviceWorker" in navigator)||await Notification.requestPermission()!=="granted")throw Error("Allow notifications on this device first.");
 const config=await fetch("/api/notifications/push/config",{cache:"no-store"}).then(r=>r.json());
 const {firebase,publicKey,enabled}=config.data;
 await navigator.serviceWorker.register("/zerion-push-sw.js",{scope:"/"});
 const registration=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(()=>reject(Error("Notification service timed out.")),8000))]);
 const current=await registration.pushManager.getSubscription();
 const previousEndpoint=localStorage.getItem("zx-push-endpoint")||current?.endpoint;
 let data:Record<string,unknown>;
 let endpoint:string;
 if(firebase){
  const [{initializeApp,getApps},{getMessaging,getToken}]=await Promise.all([import("@firebase/app"),import("@firebase/messaging")]);
  const app=getApps().find(a=>a.name==="zerion-push")??initializeApp(firebase.config,"zerion-push");
  if(current&&String(new Uint8Array(current.options.applicationServerKey??new ArrayBuffer(0)))!==String(decode(firebase.vapidKey)))await current.unsubscribe();
  const token=await getToken(getMessaging(app),{vapidKey:firebase.vapidKey,serviceWorkerRegistration:registration});
  if(!token)throw Error("Could not register this device.");
  endpoint="fcm:"+token;
  data={fcmToken:token,previousEndpoint};
 }else{
  if(!publicKey||!enabled)throw Error("Push is unavailable.");
  const subscription=current??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decode(publicKey)});
  data={...subscription.toJSON(),previousEndpoint};endpoint=subscription.endpoint;
 }
 const response=await fetch("/api/notifications/push/subscribe",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
 if(!response.ok)throw Error("Please retry.");
 localStorage.setItem("zx-push-endpoint",endpoint);
 return firebase?"Firebase Cloud Messaging":"Web Push";
}
