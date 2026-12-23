import {AccountCommandCenter} from "@/components/dashboard/account-command-center";
import {paperStore} from "@/lib/paper/paper-store";
import {listUserStrategies} from "@/lib/strategy/strategy-repository";
import {alertStore} from "@/lib/alerts/alert-store";
import {watchlistStore} from "@/lib/watchlists/watchlist-store";
import {requirePermission} from "@/lib/auth/require-permission";
import {loadDashboardSection} from "@/lib/dashboard/load-section";
import {RefreshDashboard} from "@/components/dashboard/refresh-dashboard";
export default async function DashboardPage(){
 await requirePermission("dashboard.read");
 const [account,positions,strategies,alerts,watchlist]=await Promise.all([
 loadDashboardSection("paper-account",()=>paperStore.getDashboardSnapshot()),
 loadDashboardSection("paper-positions",()=>paperStore.listPositions()),
 loadDashboardSection("strategies",()=>listUserStrategies()),
 loadDashboardSection("alerts",()=>alertStore.list()),
 loadDashboardSection("watchlist",()=>watchlistStore.getDefault())]);
 const unavailable=[account,positions,strategies,alerts,watchlist].some(value=>value===null);
 return <main className="dashboard-page x1-page-enter"><div className="page-heading x1-page-heading"><div><p className="eyebrow">Welcome to Zerion X1</p><h1>Market Command Center</h1><p>Research, simulation and strategy operations.</p></div><span className="status-pill">Live data only when verified</span></div>{unavailable&&<section className="x1-luxury-panel" role="status"><h2>Some account data is unavailable</h2><p>Your session is verified. Missing balances and records are not shown as zero. Retry to reload them.</p><RefreshDashboard/></section>}<AccountCommandCenter account={account} positions={positions} strategies={strategies} alerts={alerts?.length??null} watchlistCount={watchlist?.items.length??null}/></main>
}
