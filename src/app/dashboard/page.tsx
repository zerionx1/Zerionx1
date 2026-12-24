import {readPaperUsdInr} from "@/lib/forex-paper/display-rate";
import {paperStore} from "@/lib/paper/paper-store";
import {loadDashboardSection} from "@/lib/dashboard/load-section";
import {MobileHome} from "@/components/mobile/home";
import {requirePermission} from "@/lib/auth/require-permission";
export default async function DashboardPage(){
 await requirePermission("dashboard.read");
 const [account,rate]=await Promise.all([loadDashboardSection("paper-account",()=>paperStore.getDashboardSnapshot()),readPaperUsdInr()]);
 return <MobileHome account={account} rate={rate}/>;
}
