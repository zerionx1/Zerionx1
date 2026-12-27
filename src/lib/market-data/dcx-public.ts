import {dcxTrade} from "./display-tick";

// Public market data only. No credentials or orders travel over this connection.
export function openDcx(ids:string[],receive:(q:NonNullable<ReturnType<typeof dcxTrade>>)=>void){
 const wanted=new Set(ids.map(id=>id.toUpperCase()));
 let closed=false, socket:WebSocket|undefined,attempt=0;
 let ping:ReturnType<typeof setTimeout>,deadline:ReturnType<typeof setTimeout>,retry:ReturnType<typeof setTimeout>;
 function connect(){
  if(closed)return;
  const ws=new WebSocket("wss://stream.coindcx.com/socket.io/?EIO=3&transport=websocket");
  socket=ws;
  let interval=25000;
  const watchdog=(ms:number)=>{clearTimeout(deadline);deadline=setTimeout(()=>ws.close(),ms)};
  function heartbeat(){clearTimeout(ping);ping=setTimeout(()=>{if(ws.readyState===WebSocket.OPEN){ws.send("2");watchdog(12000)}},interval)}
  watchdog(12000);
  ws.onmessage=e=>{
   if(closed||typeof e.data!=="string")return;
   try{
    if(e.data.startsWith("0")){
     interval=Math.min(25000,Math.max(1000,Number(JSON.parse(e.data.slice(1)).pingInterval)||25000));heartbeat();
    }else if(e.data.startsWith("40")){
     clearTimeout(deadline);attempt=0;
     for(const key of wanted){
      const [type,pair]=key.split(":");
      ws.send('42'+JSON.stringify(["join",{channelName:pair+(type==="COINDCX"?"@trades":"@trades-futures")}]));
     }
    }else if(e.data==="3"){clearTimeout(deadline);heartbeat()}
    else if(e.data==="2")ws.send("3");
    else if(e.data.startsWith("42")){
     const [event,value]=JSON.parse(e.data.slice(2));
     const trade=event==="new-trade"?dcxTrade(value):null;
     if(trade&&wanted.has(trade.instrumentId.toUpperCase()))receive(trade);
    }
   }catch{/* Ignore a malformed provider packet. */}
  };
  ws.onclose=()=>{clearTimeout(ping);clearTimeout(deadline);if(!closed)retry=setTimeout(connect,Math.min(20000,750*2**attempt++))};
 }
 connect();
 return ()=>{closed=true;clearTimeout(retry);clearTimeout(ping);clearTimeout(deadline);socket?.close()};
}
