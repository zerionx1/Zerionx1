import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/supabase/server-auth";
import { currentUser, select } from "@/lib/supabase/rest";
import { verifyStagedMt5Connection } from "@/lib/brokers/mt5-connection-service";
import { ForexResearchClient, type ResearchFrame } from "@/lib/market-data/providers/biquote/research-client";
import { demoSymbol } from "@/lib/market-data/providers/biquote/demo-client";
import { createForexDemo, readForexDemo, placeForexDemo, closeForexDemo, forexDemoEnabled, forexResearchEnabled } from "@/lib/market-data/providers/biquote/demo-service";
import { ZerionProChart } from "@/components/charts/zerion-pro-chart";
export const dynamic="force-dynamic";
const path="/dashboard/markets/forex";
const frames:ResearchFrame[]=["1m","5m","15m","30m","1h","4h","1d"];
const fmt=(n:number|null|undefined)=>typeof n==="number"&&Number.isFinite(n)?n.toLocaleString("en-US",{maximumFractionDigits:6}):"—";
const go=(status:string,symbol:string)=>redirect(path+"?symbol="+encodeURIComponent(symbol)+"&status="+encodeURIComponent(status));
function textField(f:FormData,key:string){const v=f.get(key);return typeof v==="string"?v:"";}
async function createAction(f:FormData){"use server";let status="demo-error";try{await createForexDemo(Number(textField(f,"balance")),Number(textField(f,"leverage")));status="demo-created";}catch{}go(status,"EURUSD");}
async function orderAction(f:FormData){"use server";let status="demo-error",symbol="EURUSD";try{symbol=demoSymbol(textField(f,"symbol"));const side=textField(f,"side");if(side!=="buy"&&side!=="sell")throw new Error("Invalid side");await placeForexDemo(textField(f,"requestId"),{symbol,side,volume:Number(textField(f,"volume")),stopLoss:Number(textField(f,"stopLoss")),takeProfit:Number(textField(f,"takeProfit"))});status="demo-order";}catch{}go(status,symbol);}
async function closeAction(f:FormData){"use server";let status="demo-error";try{await closeForexDemo(textField(f,"requestId"),Number(textField(f,"positionId")));status="demo-close";}catch{}go(status,"EURUSD");}
async function verifyAction(){"use server";let status="mt5-error";try{const u=await currentUser();const result=await verifyStagedMt5Connection(u.id);status=result.state==="connected"?"mt5-verified":"mt5-pending";}catch{}go(status,"EURUSD");}
const messages:Record<string,string>={"demo-error":"Request refused or not confirmed. Review account and positions before trying again; no automatic retry.","demo-created":"Virtual USD account created.","demo-order":"Virtual order confirmed by the simulator.","demo-close":"Virtual position closed.","mt5-error":"MT5 verification unsuccessful. Review the broker connection.","mt5-pending":"MT5 terminal or account not yet verified.","mt5-verified":"MT5 account accepted by the broker terminal."};
export default async function ForexPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const session=await getServerSession();if(!session)redirect("/login?next="+encodeURIComponent(path));
  const q=await searchParams;const one=(k:string)=>typeof q[k]==="string"?q[k] as string:"";
  let symbol="EURUSD";try{symbol=demoSymbol(one("symbol")||symbol);}catch{}
  const frame=frames.find(t=>t===one("tf"))??"15m";
  const enabled=forexResearchEnabled();
  const paperEnabled=forexDemoEnabled();
  const research=new ForexResearchClient();
  const [catalog,tick,bars,demo,mt5]=await Promise.all([
    enabled?research.symbols().then(rows=>rows.filter(row=>row.type==="Forex")).catch(()=>[]):Promise.resolve([]),
    enabled?research.quote(symbol).catch(()=>null):Promise.resolve(null),
    enabled?research.candles(symbol,frame,200).catch(()=>[]):Promise.resolve([]),
    paperEnabled?readForexDemo().catch(()=>({state:"error" as const})):Promise.resolve({state:"disabled" as const}),
    select("broker_connections","owner_id=eq."+encodeURIComponent(session.user.id)+"&broker_key=eq.exness-mt5&select=status&limit=1").catch(()=>[]),
  ]);
  const candles=bars.map(b=>({time:new Date(b.openTime).toISOString(),open:b.open,high:b.high,low:b.low,close:b.close}));
  return <main className="dashboard-page space-y-5 x1-page-enter"><div className="page-heading"><div><p className="eyebrow">Forex · Indicative feed</p><h1>Forex trading workspace</h1><p>Indicative Biquote market data, separate virtual USD account and MT5 broker access. No real funds or MT5 credentials are sent to Biquote.</p></div><Link href="/dashboard/markets" className="zx-secondary-action">All markets</Link></div>
  {messages[one("status")]&&<p className="panel p-4" role="status">{messages[one("status")]}</p>}
  {!enabled&&<p className="panel p-4">Research sandbox is not enabled on this deployment. Provider rights and connectivity must be verified before release.</p>}
  <nav aria-label="Forex workspaces" className="grid gap-3 sm:grid-cols-3"><a className="x1-metric-card" href="#forex-chart"><strong>Market research</strong><small>Pairs, price and charts</small></a><a className="x1-metric-card" href="#forex-paper"><strong>Paper sandbox</strong><small>Virtual USD account</small></a><a className="x1-metric-card" href="#forex-live"><strong>MT5 broker</strong><small>Separate live eligibility</small></a></nav>
  <section id="forex-chart" className="x1-luxury-panel p-4 space-y-3"><h2>Market data &amp; chart</h2><form className="flex flex-wrap gap-3 items-end" method="get" action={path}><label>Search currency pair <input name="symbol" list="forex-catalog" defaultValue={symbol} required maxLength={40} className="min-h-12 w-full rounded-lg border px-3"/></label><datalist id="forex-catalog">{catalog.map(c=><option key={c.symbol} value={c.symbol}>{c.description}</option>)}</datalist><label>Timeframe <select name="tf" defaultValue={frame}>{frames.map(f=><option key={f}>{f}</option>)}</select></label><button className="zx-secondary-action">Select instrument</button></form>
  <div className="flex flex-wrap gap-2" aria-label="Popular currency pairs">{["EURUSD","GBPUSD","USDJPY","USDCHF","AUDUSD","USDCAD","NZDUSD","EURGBP","EURJPY","GBPJPY"].map(pair=><Link key={pair} aria-current={symbol===pair?"page":undefined} className="zx-secondary-action" href={path+"?symbol="+pair+"&tf="+frame}>{pair}</Link>)}</div><p>Source: Biquote indicative prices · {tick?tick.quality:"unavailable"} · {tick?new Date(tick.eventTime).toISOString():"No verified timestamp"}</p>
  {tick&&<p>{symbol} · Mid {fmt(tick.price)} · Bid {fmt(tick.bid)} · Ask {fmt(tick.ask)}</p>}
  {candles.length>0?<ZerionProChart key={symbol+frame} candles={candles} symbol={symbol+" · Indicative"} instrumentId={"biquote-research:"+symbol} timeframe={frame} livePrice={tick?.price??null} height={460}/>:<p role="status">No verified price history available.</p>}
  <p>Rolling mid-price history; incomplete candles and data gaps may occur. Not a broker-executable quote.</p></section>
  <section id="forex-paper" className="x1-luxury-panel p-4 space-y-3"><h2>Forex paper sandbox · USD</h2><p>Simulation uses bid/ask and provider contract lots. Take-profit and stop-loss are evaluated by the simulator against its sampled quotes, including when this page is closed. No guaranteed uptime or exact fills.</p>
  {demo.state==="disabled"&&<p>Paper execution is disabled until provider connectivity and private account storage have been verified.</p>}
  {demo.state==="missing"&&<form action={createAction} className="flex flex-wrap gap-3 items-end"><label>Virtual USD balance <input name="balance" type="number" min="100" max="10000000" defaultValue="10000" required/></label><label>Virtual leverage <input name="leverage" type="number" min="1" max="1000" defaultValue="1" required/></label><button className="zx-secondary-action">Create virtual account</button></form>}
  {demo.state==="pending"&&<p>Creation not confirmed. Do not create a duplicate account; reconciliation required.</p>}
  {demo.state==="error"&&<p>Virtual account data unavailable. Review existing account before retrying.</p>}
  {demo.state==="ready"&&<><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[["Virtual balance","USD "+fmt(demo.account.balance)],["Virtual equity","USD "+fmt(demo.account.equity)],["Free margin","USD "+fmt(demo.account.freeMargin)],["Leverage",fmt(demo.account.leverage)+"×"]].map(([label,value])=><article key={label} className="x1-metric-card"><span>{label}</span><strong>{value}</strong></article>)}</div>
  {demo.locked&&<p role="alert">A previous virtual request needs reconciliation. New mutations are locked.</p>}
  <form action={orderAction} className="flex flex-wrap gap-3 items-end"><input type="hidden" name="symbol" value={symbol}/><input type="hidden" name="requestId" value={crypto.randomUUID()}/><label>Side <select name="side"><option value="buy">Buy</option><option value="sell">Sell</option></select></label><label>Lots <input type="number" name="volume" min="0.000001" step="any" required/></label><label>Stop loss <input type="number" name="stopLoss" min="0.000001" step="any" required/></label><label>Take profit <input type="number" name="takeProfit" min="0.000001" step="any" required/></label><button className="zx-secondary-action" disabled={demo.locked||tick?.quality!=="indicative"}>Submit paper order</button></form>
  <h3>Open virtual positions</h3>{demo.positions.length===0&&<p>No open positions.</p>}{demo.positions.map(p=><div className="flex flex-wrap gap-3 items-center" key={p.id}><span>{p.symbol} · {p.side} · {fmt(p.volume)} lots · Entry {fmt(p.openPrice)} · Current {fmt(p.currentPrice)} · SL {fmt(p.stopLoss)} · TP {fmt(p.takeProfit)} · P&amp;L ${fmt(p.profit)}</span><form action={closeAction}><input type="hidden" name="positionId" value={p.id}/><input type="hidden" name="requestId" value={crypto.randomUUID()}/><button className="zx-secondary-action" disabled={demo.locked}>Square off paper position</button></form></div>)}
  <h3>Virtual trade history</h3>{demo.history.length===0&&<p>No closed trades.</p>}{demo.history.map(d=><p key={d.id}>{d.symbol} · {d.reason} · Exit {fmt(d.closePrice)} · P&amp;L ${fmt(d.profit)}</p>)}</>}
  </section><section id="forex-live" className="x1-luxury-panel p-4 space-y-3"><h2>MT5 broker execution</h2><p>Saved account status: {String(mt5[0]?.status??"not connected")}. This is not a current login test. Real execution requires an authorised broker account, reachable terminal or approved direct API, and demo certification. The indicative feed cannot place real orders.</p><div className="flex flex-wrap gap-3"><Link className="zx-secondary-action" href="/dashboard/brokers">Connect broker</Link><form action={verifyAction}><button className="zx-secondary-action">Verify MT5 login</button></form></div></section></main>;
}
