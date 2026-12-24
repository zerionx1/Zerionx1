import { MarketChartTerminal } from "@/components/markets/market-chart-terminal";
export default function ChartsPage() {
  return <main className="dashboard-page zx-chart-dedicated">
    <h1>Charts</h1>
    <MarketChartTerminal />
  </main>;
}
