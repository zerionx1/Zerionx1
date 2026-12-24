import {Library} from "@/components/mobile/studies";
import {StrategyWorkspaceTabs} from "@/components/strategies/strategy-workspace-tabs";
import {listUserStrategies} from "@/lib/strategy/strategy-repository";
export default async function Page(){
 const strategies=await listUserStrategies().catch(()=>null);
 return <main className="dashboard-page"><Library/><details className="z-card"><summary>Strategy editor &amp; backtests</summary>{strategies?<StrategyWorkspaceTabs strategies={strategies}/>:<p>Saved strategies unavailable. Try again.</p>}</details></main>
}
