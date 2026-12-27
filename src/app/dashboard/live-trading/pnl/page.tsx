import {UnifiedPositionsCenter} from "@/components/portfolio/unified-positions-center";
import Link from "next/link";
export default function Page(){
 return <main className="dashboard-page zt-pnl"><h1>Real P&amp;L</h1>
 <p>Open positions in each broker’s own currency. Wallet balances are excluded.</p>
 <UnifiedPositionsCenter summaryOnly/>
 <Link className="zx-primary-action" href="/dashboard/charts?mode=live">Trade on chart</Link>
 </main>
}
