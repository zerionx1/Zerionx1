import Link from "next/link";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth/require-permission";
import { paperMoney } from "@/lib/forex-paper/display-money";
import { forexPair } from "@/lib/forex-paper/ledger";
import { closeInternalForexOrder, createInternalForexAccount, internalForexEnabled, placeInternalForexOrder, readInternalForexAccount } from "@/lib/forex-paper/service";

export const dynamic="force-dynamic";
const path="/dashboard/markets/forex/paper";
const field=(f:FormData,key:string)=>String(f.get(key)??"");
const fmt=(v:number|null)=>v===null||!Number.isFinite(v)?"Unavailable":v.toLocaleString("en-US",{maximumFractionDigits:6});
function back(symbol:string,status:string){redirect(path+"?"+new URLSearchParams({symbol,status}));}
async function createAction(f:FormData){"use server";let status="review";try{await createInternalForexAccount(Number(field(f,"balance")));status="created";}catch{}back("EURUSD",status);}
async function orderAction(f:FormData){"use server";let status="review",symbol="EURUSD";try{symbol=forexPair(field(f,"symbol")).symbol;const side=field(f,"side");if(side!=="buy"&&side!=="sell")throw new Error("Invalid side");await placeInternalForexOrder({requestId:field(f,"requestId"),symbol,side,units:Number(field(f,"units"))});status="filled";}catch{}back(symbol,status);}
async function closeAction(f:FormData){"use server";let status="review";try{await closeInternalForexOrder(field(f,"requestId"),field(f,"positionId"));status="closed";}catch{}back("EURUSD",status);}
const messages:Record<string,string>={created:"Internal virtual INR account created.",filled:"Internal paper fill confirmed.",closed:"Internal paper position closed.",review:"Request refused or not confirmed. Check the current account before trying again."};

export default async function InternalForexPaperPage({searchParams}:{searchParams:Promise<{symbol?:string;status?:string}>}){
  await requirePermission("dashboard.read");const params=await searchParams;
  let symbol="EURUSD";try{symbol=forexPair(params.symbol??symbol).symbol;}catch{}
  const account=internalForexEnabled()?await readInternalForexAccount().catch(()=>({state:"error" as const})):{state:"disabled" as const};
  return <main className="dashboard-page space-y-5">
    <div className="page-heading"><div><p className="eyebrow">ZERION INTERNAL · PAPER ONLY</p><h1>Forex paper trading</h1><p>Separate virtual INR ledger. Biquote indicative data only; no external simulator account and no MT5 execution.</p></div><Link className="zx-secondary-action" href={"/dashboard/markets/forex?symbol="+encodeURIComponent(symbol)}>Forex chart</Link></div>
    {!!params.status&&messages[params.status]&&<p role="status" className="x1-luxury-panel">{messages[params.status]}</p>}
    <section className="x1-luxury-panel space-y-3">
      <h2>Paper account</h2><p>INR is the actual virtual ledger currency. USD is a read-only estimate using the current verified indicative USD/INR rate; it does not change capital.</p><p>This pilot uses fully collateralised 1x exposure and whole base-currency units. Market orders and manual exits only. No automatic stops, targets, fees, swaps or liquidation model; virtual losses can exceed the initial capital. Prices are indicative, not executable broker quotes.</p>
      {account.state==="disabled"&&<p role="status">Internal Forex paper trading is not enabled until the private storage schema and data access are verified.</p>}
      {account.state==="error"&&<p role="status">Internal account could not be loaded. No zero balances are substituted.</p>}
      {account.state==="missing"&&<form action={createAction} className="flex flex-wrap items-end gap-3"><label>Virtual starting INR balance<input type="number" name="balance" min="1000" max="100000000" step=".01" required/></label><button className="zx-secondary-action">Create internal account</button></form>}
      {account.state==="ready"&&<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[["Virtual balance",account.account.balance],["Virtual equity",account.account.equity],["Reserved margin",account.account.margin],["Free margin",account.account.freeMargin]].map(([label,value])=><article className="x1-metric-card" key={String(label)}><span>{label}</span><strong>{paperMoney(value,"INR",account.account.usdInr).primary}</strong><small>{paperMoney(value,"INR",account.account.usdInr).secondary??"USD equivalent unavailable"}</small></article>)}</div>}
    </section>
    {account.state==="ready"&&<>
      <section className="x1-luxury-panel space-y-3"><h2>New paper market order</h2>
        <form action={orderAction} className="grid gap-3 sm:grid-cols-2"><input type="hidden" name="requestId" value={crypto.randomUUID()}/><label>Currency pair<input name="symbol" defaultValue={symbol} maxLength={7} required/></label><label>Side<select name="side"><option value="buy">Buy</option><option value="sell">Sell</option></select></label><label>Base currency units<input name="units" type="number" min="1" max="1000000" step="1" required/></label><button className="zx-secondary-action" disabled={account.account.freeMargin===null}>Submit simulated order</button></form>
      </section>
      <section className="x1-luxury-panel space-y-3"><h2>Open internal positions</h2>
        {!account.positions.length&&<p>No open internal positions.</p>}
        <div className="grid gap-3 sm:grid-cols-2">{account.positions.map(p=><article className="x1-metric-card space-y-2" key={p.id}><strong>{p.symbol} · {p.side.toUpperCase()}</strong><span>{p.units} base units · Entry {fmt(p.openPrice)}</span><span>Current exit quote {fmt(p.currentPrice)}</span><strong>{paperMoney(p.profit,"INR",account.account.usdInr).primary}</strong><small>{paperMoney(p.profit,"INR",account.account.usdInr).secondary??"USD equivalent unavailable"}</small><form action={closeAction}><input type="hidden" name="positionId" value={p.id}/><input type="hidden" name="requestId" value={crypto.randomUUID()}/><button className="zx-secondary-action" disabled={p.currentPrice===null}>Close paper position</button></form></article>)}</div>
      </section>
      <section className="x1-luxury-panel space-y-3"><h2>Internal trade history</h2>{!account.history.length&&<p>No closed internal trades.</p>}<div className="grid gap-3 sm:grid-cols-2">{account.history.map(p=><article className="x1-metric-card" key={p.id}><strong>{p.symbol} · {p.side}</strong><span>{p.units} units · Exit {fmt(p.exit)}</span><strong>{paperMoney(p.profit,"INR",account.account.usdInr).primary}</strong><small>{new Date(p.closedAt).toLocaleString("en-US",{timeZone:"UTC"})} UTC</small></article>)}</div></section>
    </>}
  </main>;
}
