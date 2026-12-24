import {DashboardShell} from "@/components/dashboard/shell";
import {AppOnly} from "@/components/mobile/app-entry";
import {requirePermission} from "@/lib/auth/require-permission";
export default async function Layout({children}:{children:React.ReactNode}){
 const {user}=await requirePermission("dashboard.read");
 return <AppOnly><DashboardShell owner={user.id} founder={user.role==="founder"}>{children}</DashboardShell></AppOnly>;
}
