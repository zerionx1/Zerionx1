import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/supabase/server-auth";
import { currentUser, select } from "@/lib/supabase/rest";
import { verifyStagedMt5Connection } from "@/lib/brokers/mt5-connection-service";
import { ForexResearchClient, type ResearchFrame } from "@/lib/market-data/providers/biquote/research-client";
import { demoSymbol } from "@/lib/market-data/providers/biquote/demo-client";
import { readForexDemo, closeForexDemo, forexDemoEnabled, forexResearchEnabled } from "@/lib/market-data/providers/biquote/demo-service";
import { ZerionProChart } from "@/components/charts/zerion-pro-chart";
export const dynamic="force-dynamic";
const path="/dashboard/markets/forex";
const frames:ResearchFrame[]=["1m","5m","15m","30m","1h","4h","1d"];
const fmt=(n:number|null|undefined)=>typeof n==="number"&&Number.isFinite(n)?n.toLocaleString("en-US",{maximumFractionDigits:6}):"—";
const go=(status:string,symbol:string)=>redirect(path+"?symbol="+encodeURIComponent(symbol)+"&status="+encodeURIComponent(status));
function textField(f:FormData,key:string){const v=f.get(key);return typeof v==="string"?v:"";}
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
  if(!enabled)return <main className="z-library"><h1>Forex</h1>
   <section className="z-card z-library"><h2>Exness MT5</h2>
    {messages[one("status")]&&<p role="status">{messages[one("status")]}</p>}
    {mt5[0]?.status==="connected"?<p>Account linked</p>:<p>Connect MT5 to view broker charts.</p>}
    {mt5[0]?.status==="authorizing"&&<form action={verifyAction}><button className="z-solid">Verify saved login</button></form>}
    <Link href="/dashboard/brokers" className="z-solid">Manage brokers</Link></section>
   <section className="z-card z-library"><h2>Charts</h2>
    {["XAUUSD","EURUSD","GBPUSD","USDJPY","AUDUSD","USDCHF"].map(s=><Link className="z-control" key={s} href={"/dashboard/charts?symbol="+s+"&instrument=forex:"+s}>{s} ↗</Link>)}</section></main>;
  return <main className="dashboard-page space-y-5 x1-page-enter"><h1>Forex</h1>
  {messages[one("status")]&&<p className="panel p-4" role="status">{messages[one("status")]}</p>}

  <nav aria-label="Forex workspaces" className="grid gap-3 sm:grid-cols-3"><a className="x1-metric-card" href="#forex-chart"><strong>Market research</strong><small>Pairs, price and charts</small></a><Link className="x1-metric-card" href={"/dashboard/markets/forex/paper?symbol="+encodeURIComponent(symbol)}><strong>Internal paper trading</strong><small>Zerion virtual INR ledger</small></Link><a className="x1-metric-card" href="#forex-live"><strong>MT5 broker</strong><small>Separate live eligibility</small></a></nav>
  <section id="forex-chart" className="x1-luxury-panel p-4 space-y-3"><h2>Market data &amp; chart</h2><form className="flex flex-wrap gap-3 items-end" method="get" action={path}><label>Search currency pair <input name="symbol" list="forex-catalog" defaultValue={symbol} required maxLength={40} className="min-h-12 w-full rounded-lg border px-3"/></label><datalist id="forex-catalog">{catalog.map(c=><option key={c.symbol} value={c.symbol}>{c.description}</option>)}</datalist><label>Timeframe <select name="tf" defaultValue={frame}>{frames.map(f=><option key={f}>{f}</option>)}</select></label><button className="zx-secondary-action">Select instrument</button></form>
  <div className="flex flex-wrap gap-2" aria-label="Popular currency pairs">{["EURUSD","GBPUSD","USDJPY","USDCHF","AUDUSD","USDCAD","NZDUSD","EURGBP","EURJPY","GBPJPY"].map(pair=><Link key={pair} aria-current={symbol===pair?"page":undefined} className="zx-secondary-action" href={path+"?symbol="+pair+"&tf="+frame}>{pair}</Link>)}</div><p>Source: Biquote indicative prices · {tick?tick.quality:"unavailable"} · {tick?new Date(tick.eventTime).toISOString():"No verified timestamp"}</p>
  {tick&&<p>{symbol} · Mid {fmt(tick.price)} · Bid {fmt(tick.bid)} · Ask {fmt(tick.ask)}</p>}
  {candles.length>0?<ZerionProChart key={symbol+frame} candles={candles} symbol={symbol+" · Indicative"} instrumentId={"biquote-research:"+symbol} timeframe={frame} livePrice={tick?.price??null} height={460}/>:<p role="status">No verified price history available.</p>}
  <p>Rolling mid-price history; incomplete candles and data gaps may occur. Not a broker-executable quote.</p></section>
  {demo.state!=="disabled"&&<section id="forex-paper" className="x1-luxury-panel p-4 space-y-3"><h2>Legacy external paper sandbox · USD</h2><p>Existing external virtual positions can be reviewed and closed here. New paper accounts and orders belong to the internal Zerion ledger.</p><Link href={"/dashboard/markets/forex/paper?symbol="+encodeURIComponent(symbol)} className="zx-secondary-action">Open internal paper trading</Link>

  {demo.state==="missing"&&<p>No legacy external paper account.</p>}
  {demo.state==="pending"&&<p>Creation not confirmed. Do not create a duplicate account; reconciliation required.</p>}
  {demo.state==="error"&&<p>Virtual account data unavailable. Review existing account before retrying.</p>}
  {demo.state==="ready"&&<><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[["Virtual balance","USD "+fmt(demo.account.balance)],["Virtual equity","USD "+fmt(demo.account.equity)],["Free margin","USD "+fmt(demo.account.freeMargin)],["Leverage",fmt(demo.account.leverage)+"×"]].map(([label,value])=><article key={label} className="x1-metric-card"><span>{label}</span><strong>{value}</strong></article>)}</div>
  {demo.locked&&<p role="alert">A previous virtual request needs reconciliation. New mutations are locked.</p>}
  <h3>Open virtual positions</h3>{demo.positions.length===0&&<p>No open positions.</p>}{demo.positions.map(p=><div className="flex flex-wrap gap-3 items-center" key={p.id}><span>{p.symbol} · {p.side} · {fmt(p.volume)} lots · Entry {fmt(p.openPrice)} · Current {fmt(p.currentPrice)} · SL {fmt(p.stopLoss)} · TP {fmt(p.takeProfit)} · P&amp;L ${fmt(p.profit)}</span><form action={closeAction}><input type="hidden" name="positionId" value={p.id}/><input type="hidden" name="requestId" value={crypto.randomUUID()}/><button className="zx-secondary-action" disabled={demo.locked}>Square off paper position</button></form></div>)}
  <h3>Virtual trade history</h3>{demo.history.length===0&&<p>No closed trades.</p>}{demo.history.map(d=><p key={d.id}>{d.symbol} · {d.reason} · Exit {fmt(d.closePrice)} · P&amp;L ${fmt(d.profit)}</p>)}</>}
  </section>}<section id="forex-live" className="x1-luxury-panel p-4 space-y-3"><h2>MT5 broker execution</h2><p>Saved account status: {String(mt5[0]?.status??"not connected")}. Verify your account to refresh its status.</p><div className="flex flex-wrap gap-3"><Link className="zx-secondary-action" href="/dashboard/brokers">Connect broker</Link><form action={verifyAction}><button className="zx-secondary-action">Verify MT5 login</button></form></div></section></main>;
}
