import {getUpstoxAccessTokenForUplink} from "@/lib/brokers/upstox-client";
import {connectUpstoxV3MarketFeed,type UpstoxV3FeedHandle} from "@/lib/market-data/providers/upstox/socket";
import {normalizeUpstoxFeedQuote} from "@/lib/market-data/providers/upstox/feed-normalizer";
import {getServerSession} from "@/lib/supabase/server-auth";

export const maxDuration=60;
export async function GET(request:Request){
 const ids=new URL(request.url).searchParams.getAll("id");
 const keys=new Set(ids.map(id=>id.replace(/^upstox:/i,"")).filter(key=>/^(NSE|BSE)_(EQ|FO|INDEX)\|[\w .&-]{1,70}$/.test(key)));
 if(!keys.size||ids.length>50)return new Response(null,{status:400});
 if(!await getServerSession())return new Response(null,{status:401});
 const accessToken=await getUpstoxAccessTokenForUplink().catch(()=>null);
 if(!accessToken)return new Response(null,{status:403});
 let close=()=>{};
 const stream=new ReadableStream<Uint8Array>({
  start(controller){
   let handle:UpstoxV3FeedHandle|undefined,closed=false;
   const send=(s:string)=>{if(!closed)controller.enqueue(new TextEncoder().encode(s+"\n\n"))};
   const timer=setTimeout(()=>close(),52000);
   const beat=setInterval(()=>send(": keepalive"),12000);
   close=()=>{
    if(closed)return;
    closed=true;clearTimeout(timer);clearInterval(beat);
    request.signal.removeEventListener("abort",close);
    handle?.socket.terminate();
    try{controller.close()}catch{}
   };
   request.signal.addEventListener("abort",close);
   send("retry: 3000");
   void connectUpstoxV3MarketFeed({accessToken,instrumentKeys:[...keys],mode:"ltpc",onClose:close,onError:close,onMessage(raw){
    const msg=raw as {type?:string;currentTs?:number;feeds?:Record<string,unknown>};
    for(const [key,value] of Object.entries(msg.feeds??{})){
     if(!keys.has(key))continue;
     try{
      const tick=normalizeUpstoxFeedQuote(key,value,msg.type==="live_feed"?msg.currentTs:undefined);
      send("data: "+JSON.stringify(tick));
     }catch{/* Reject invalid or late provider frames. */}
    }
   }}).then(h=>{handle=h;if(closed)h.socket.terminate()}).catch(close);
  },cancel(){close()}
 });
 return new Response(stream,{headers:{"Content-Type":"text/event-stream","Cache-Control":"private, no-store, no-transform","X-Accel-Buffering":"no"}});
}
