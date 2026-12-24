// Personalized routes, API responses and trading data are never cached.
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
 if(event.request.mode==="navigate")event.respondWith(fetch(event.request).catch(()=>new Response("<meta name=viewport content='width=device-width,initial-scale=1'><title>Zerion X1</title><main style='font:18px system-ui;padding:32px;color:#2E3A2F;background:#F8F6EE'><b>Zerion X1</b><p>You’re offline. Reconnect to check prices and orders.</p><a href='/install'>Try again</a></main>",{headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store"}})));
});
function safeRoute(value){
 try{
  const url=new URL(value,self.location.origin);
  if(url.origin===self.location.origin&&/^\/dashboard(?:\/|$)/.test(url.pathname))return url.href;
 }catch{}
 return new URL("/dashboard/notifications",self.location.origin).href;
}
self.addEventListener("push",event=>{
 let payload;
 try{const json=event.data.json();payload=json.data?.title?json.data:json}catch{return}
 if(!payload?.title||!payload.body)return;
 event.waitUntil(self.registration.showNotification(payload.title,{body:payload.body,icon:"/app-icon/192",tag:payload.tag||"zerion",renotify:false,data:{url:safeRoute(payload.url)}}));
});
self.addEventListener("notificationclick",event=>{
 event.notification.close();
 const url=safeRoute(event.notification.data?.url);
 event.waitUntil((async()=>{
  const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
  const app=windows.find(c=>new URL(c.url).pathname.startsWith("/dashboard"));
  if(app){await app.navigate(url);return app.focus()}
  return self.clients.openWindow(url);
 })());
});
