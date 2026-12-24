import { UnifiedPositionsCenter } from "@/components/portfolio/unified-positions-center";

export default async function PositionsPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const params = await searchParams;
  return <main className="dashboard-page x1-page-enter">
    <div className="page-heading x1-page-heading"><div><p className="eyebrow">ACCOUNT SEPARATION</p><h1>Positions</h1><p>Separate paper and live tracks, classified by account. No combined cross-currency P&amp;L.</p></div></div>
    <UnifiedPositionsCenter initialMode={params.mode === "live" ? "live" : "paper"}/>
  </main>;
}
