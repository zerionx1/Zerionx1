import {KillSwitchCard} from "@/components/risk/kill-switch-card";
import {TradingRiskControlsPanel} from "@/components/risk/trading-risk-controls";
import {PositionSizeCalculator} from "@/components/risk/position-size-calculator";
export default function Risk(){return <main className="dashboard-page zt-risk"><TradingRiskControlsPanel/><KillSwitchCard/><details className="z-card"><summary>Position size calculator</summary><PositionSizeCalculator/></details></main>}
