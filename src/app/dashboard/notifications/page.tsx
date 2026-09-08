import { NotificationPreferences } from "@/components/notifications/notification-preferences";
import { AgentOpportunityInbox } from "@/components/notifications/agent-opportunity-inbox";
import { NotificationInboxList } from "@/components/notifications/notification-inbox-list";

export default function Page() {
  return (
    <main className="dashboard-page x1-page-enter">
      <div className="page-heading x1-page-heading">
        <div>
          <p className="eyebrow">Notification center</p>
          <h1>Notifications &amp; Trade Suggestions</h1>
          <p>One synchronized inbox for bell alerts, Zerion system trade suggestions, order events, risk events and delivery preferences.</p>
        </div>
      </div>
      <div className="space-y-6">
        <NotificationInboxList />
        <AgentOpportunityInbox />
        <NotificationPreferences />
      </div>
    </main>
  );
}
