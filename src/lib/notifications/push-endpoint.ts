export function safeEndpoint(input:string){
 try{
  const url=new URL(input);
  return url.protocol==="https:"&&!url.username&&!url.password&&!url.port&&["fcm.googleapis.com","updates.push.services.mozilla.com","web.push.apple.com","wns.windows.com","notify.windows.com"].some(host=>url.hostname===host||url.hostname.endsWith("."+host));
 }catch{return false}
}
