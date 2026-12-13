import { MarketChartTerminal } from "@/components/markets/market-chart-terminal";
export default function ChartsPage() {
  return <main className="dashboard-page zx-chart-dedicated">
    <div className="page-heading"><div><p className="eyebrow">WORKSPACE</p><h1>Charts</h1><p>Explore price action and manage your trading ideas.</p></div></div>
    <MarketChartTerminal />
  </main>;
}
