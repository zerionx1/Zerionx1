import { AlertsPanel } from "@/components/alerts/alerts-panel";
import { AgentOpportunityInbox } from "@/components/notifications/agent-opportunity-inbox";

export default function AlertsPage() {
  return (
    <main className="dashboard-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">ZERION CONTINUOUS ANALYSIS</p>
          <h1>Alerts &amp; Trade Suggestions</h1>
          <p>
            Zerion watches the six locked core markets, publishes qualified exact
            1:3 system setups, and lets you approve Paper or Real execution directly.
          </p>
        </div>
      </div>

      <AgentOpportunityInbox />

      <section className="mt-5">
        <div className="mb-3">
          <h2>Custom price alerts</h2>
          <p>Create your own deterministic price-condition alerts below.</p>
        </div>
        <AlertsPanel />
      </section>
    </main>
  );
}
