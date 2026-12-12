import Link from "next/link";
import {
  BrainCircuit,
  ChartNoAxesCombined,
  Landmark,
  ShieldCheck,
  WandSparkles,
  Workflow,
} from "lucide-react";
import { PricingPreview } from "@/components/marketing/pricing-preview";

const caps = [
  [
    ChartNoAxesCombined,
    "One market operating system",
    "Charts, paper trading, strategies and execution in one structured workflow.",
  ],
  [
    BrainCircuit,
    "AI-guided analysis",
    "Explain setups, compare conditions and build strategy drafts with Zerion AI.",
  ],
  [
    Workflow,
    "Strategies and automation",
    "Start from templates, customize rules, backtest and deploy controlled workflows.",
  ],
  [
    ShieldCheck,
    "Risk before execution",
    "Stop loss, target, max loss, max profit and explicit confirmation stay in the path.",
  ],
  [
    Landmark,
    "Broker-connected markets",
    "Connect supported providers when available and authorized.",
  ],
  [
    WandSparkles,
    "Built for expansion",
    "A dedicated workspace for research, risk and strategy development.",
  ],
] as const;

export function ZerionProMaxHome() {
  return <>
    <section className="zx-site-hero" id="platform">
      <div>
        <p className="zx-site-kicker">ZERION X1 / MARKET INTELLIGENCE</p>
        <h1>Trade with a clearer perspective.</h1>
        <p>Research markets, build strategies, test ideas with paper trading and manage risk from one focused workspace.</p>
        <div className="zx-site-hero-actions">
          <Link href="/signup" className="zx-site-button">Create free account</Link>
          <Link href="/login" className="zx-site-button secondary">Sign in</Link>
        </div>
      </div>
      <aside className="zx-site-terminal-card">
        <h2>Your market workspace</h2>
        <div><small>01 / RESEARCH</small><strong>Market charts &amp; structured analysis</strong></div>
        <div><small>02 / VALIDATE</small><strong>Strategy testing &amp; paper execution</strong></div>
        <div><small>03 / MANAGE</small><strong>Portfolio, risk &amp; user-approved orders</strong></div>
        <div><small>Market data depends on provider availability. No guaranteed returns.</small></div>
      </aside>
    </section>
    <section className="zx-site-feature-grid" id="how-it-works">{caps.map(([Icon,title,copy])=><article key={title}><Icon aria-hidden="true"/><h3>{title}</h3><p>{copy}</p></article>)}</section>
    <section className="zx-site-section" id="markets"><p className="eyebrow">MARKETS</p><h2>One workspace. Multiple markets.</h2><p>Explore provider-backed Indian securities, crypto and Forex, subject to account eligibility and provider availability.</p><div className="zx-site-pills">{["Equities","Indices","Futures","Options","Forex","Crypto"].map(label=><span key={label}>{label}</span>)}</div></section>
    <section className="zx-site-section"><p className="eyebrow">BUILT FOR CONTROL</p><h2>Analysis first. Execution on your terms.</h2><p>Use paper trading and strategy testing before connecting an eligible live account. All live execution remains subject to authorization and risk controls.</p></section>
    <PricingPreview />
  </>;
}
