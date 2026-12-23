import Link from "next/link";
import {
  ArrowUpRight,
  CheckCircle2,
  Circle,
  Sparkles,
  WalletCards,
} from "lucide-react";
import type { PaperAccount, PaperPosition } from "@/types/paper-trading";
import type { StrategyDefinition } from "@/types/strategy";

export function AccountCommandCenter({
  account,
  positions,
  strategies,
  alerts,
  watchlistCount,
}: {
  account: PaperAccount|null;
  positions: PaperPosition[]|null;
  strategies: StrategyDefinition[]|null;
  alerts: number|null;
  watchlistCount: number|null;
}) {
  const setup = [
    { label: "Complete your profile", done: true, href: "/dashboard/settings" },
    { label: "Create your first strategy", done: strategies===null?null:strategies.length > 0, href: "/dashboard/strategies" },
    { label: "Build a market watchlist", done: watchlistCount===null?null:watchlistCount > 0, href: "/dashboard/watchlists" },
    { label: "Place a paper order", done: positions===null?null:positions.length > 0, href: "/dashboard/paper" },
  ];
  const completed = setup.filter((item) => item.done===true).length;
  const known=setup.every(item=>item.done!==null);
  const money=(value:number|undefined)=>account&&typeof value==="number"?`${account.currency} ${value.toLocaleString()}`:"Unavailable";
  const cards = [
    ["Paper equity", money(account?.equity)],
    ["Available cash", money(account?.cashBalance)],
    ["Buying power", money(account?.buyingPower)],
    ["Total P&L", money(account?.totalPnl)],
  ];

  return (
    <div className="zx-home-command space-y-6">
      <section className="x1-hero-panel zx-home-hero">
        <div>
          <span className="x1-kicker"><Sparkles /> Portfolio intelligence</span>
          <h2>Your trading command center</h2>
          <p>
            Research, strategies, paper execution and connected markets in one
            clean workspace.
          </p>
        </div>
        <div className="x1-hero-value">
          <span>Recorded paper equity</span>
          <strong>{money(account?.equity)}</strong>
          {account&&<small className={account.totalPnl >= 0 ? "zx-positive" : "zx-negative"}>
            {account.totalPnl >= 0 ? "+" : ""}{account.totalPnl.toLocaleString()} all-time
          </small>}
        </div>
      </section>

      <section className="x1-luxury-panel"><div className="x1-panel-heading"><div><span className="x1-kicker">Simulation only</span><h3>Paper account</h3></div><Link href="/dashboard/paper">Open paper workspace</Link></div><div className="x1-metric-grid">
        {cards.map(([label, value]) => (
          <article className="x1-metric-card" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>Simulated ledger balance</small>
          </article>
        ))}
      </div>

      </section>
      <section className="x1-luxury-panel"><div className="x1-panel-heading"><div><span className="x1-kicker">Broker accounts</span><h3>Live trading</h3></div><Link href="/dashboard/live-trading">Open live workspace</Link></div><p>Live balances and positions are shown in the connected broker workspace, separately from simulation.</p><div className="x1-metric-grid">{[["Indian market","/dashboard/markets"],["Forex","/dashboard/markets/forex"],["Crypto","/dashboard/markets?market=crypto"],["Broker connections","/dashboard/brokers"]].map(([label,href])=><Link className="x1-metric-card" key={label} href={href}><strong>{label}</strong><span>Open workspace</span></Link>)}</div></section>
      <div className="zx-home-two-column">
        <section className="x1-luxury-panel">
          <div className="x1-panel-heading">
            <div>
              <span className="x1-kicker">Workspace setup</span>
              <h3>{known?`${completed} of ${setup.length} complete`:"Setup status unavailable"}</h3>
            </div>
            <span className="x1-score-ring">{known?`${Math.round((completed / setup.length) * 100)}%`:"—"}</span>
          </div>
          <div className="x1-progress"><span style={{ width: known?`${(completed / setup.length) * 100}%`:"0%" }} /></div>
          <div className="zx-home-setup-list">
            {setup.map((item) => (
              <Link className="x1-setup-row" href={item.href} key={item.label}>
                {item.done===true ? <CheckCircle2 /> : <Circle />}
                <span>{item.label}{item.done===null?" (unavailable)":""}</span>
                <ArrowUpRight />
              </Link>
            ))}
          </div>
        </section>

        <section className="x1-luxury-panel">
          <div className="x1-panel-heading">
            <div>
              <span className="x1-kicker">Workspace pulse</span>
              <h3>Account summary</h3>
            </div>
            <WalletCards />
          </div>
          <div className="x1-summary-list">
            <div><span>Open paper positions</span><strong>{positions?.length??"Unavailable"}</strong></div>
            <div><span>Saved strategies</span><strong>{strategies?.length??"Unavailable"}</strong></div>
            <div><span>Active alerts</span><strong>{alerts??"Unavailable"}</strong></div>
            <div><span>Watched instruments</span><strong>{watchlistCount??"Unavailable"}</strong></div>
          </div>
        </section>
      </div>

      <section className="x1-luxury-panel">
        <div className="x1-panel-heading">
          <div><span className="x1-kicker">Positions</span><h3>Open paper positions</h3></div>
          <Link href="/dashboard/positions">Open positions <ArrowUpRight className="inline h-4 w-4" /></Link>
        </div>
        {positions===null ? <p role="status">Paper positions could not be loaded.</p> : positions.length === 0 ? (
          <div className="x1-empty-state">
            <WalletCards />
            <h4>No open paper positions</h4>
            <p>Use a provider-backed market and place a simulated trade when you are ready.</p>
            <Link href="/dashboard/paper" className="x1-primary-link">Start paper trading</Link>
          </div>
        ) : (
          <div className="x1-position-list">
            {positions.slice(0, 5).map((position) => (
              <div key={position.id}>
                <div><strong>{position.symbol}</strong><span>{position.market} · Qty {position.quantity}</span></div>
                <div><strong>{account?.currency??""} {position.markPrice.toLocaleString()}</strong><span className={position.unrealizedPnl >= 0 ? "zx-positive" : "zx-negative"}>{position.unrealizedPnl.toLocaleString()}</span></div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
