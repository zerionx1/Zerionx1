import Link from "next/link";
import { MultiMarketExplorer } from "@/components/markets/multi-market-explorer";
export default function MarketsPage(){return <main className="dashboard-page"><h1>Markets</h1><div className="mb-4"><Link className="zx-secondary-action" href="/dashboard/markets/forex">Forex</Link></div><MultiMarketExplorer/></main>}
