import "server-only";

import {sendPushToUser} from "./web-push";
import { currentUser, insert, select, update } from "@/lib/supabase/rest";

export type ZerionNotificationKind =
  | "paper-order-filled"
  | "paper-order-rejected"
  | "paper-position-closed"
  | "live-order-update"
  | "strategy-signal"
  | "strategy-action"
  | "stop-loss-triggered"
  | "target-reached"
  | "daily-loss-threshold"
  | "daily-target-reached"
  | "broker-disconnected"
  | "stale-market-feed"
  | "market-alert"
  | "opportunity-signal"
  | "trailing-stop-suggestion"
  | "system-warning";

export type NotificationEventInput = {
  kind: ZerionNotificationKind;
  title: string;
  body: string;
  priority?: "low" | "normal" | "high";
  eventKey?: string;
  actionUrl?: string;
  data?: Record<string, unknown>;
};

export async function emitUserNotification(input: NotificationEventInput) {
  const user = await currentUser();

  if (input.eventKey) {
    const existing = await select(
      "user_notifications",
      `owner_id=eq.${user.id}&event_key=eq.${encodeURIComponent(input.eventKey)}&limit=1`,
    );
    if (existing[0]) return existing[0];
  }

  const rows = await insert<Record<string, unknown>>("user_notifications", {
    owner_id: user.id,
    kind: input.kind,
    title: input.title,
    body: input.body,
    priority: input.priority ?? "normal",
    event_key: input.eventKey ?? null,
    action_url: input.actionUrl ?? null,
    event_data: input.data ?? {},
    created_at: new Date().toISOString(),
  });
  const notification = rows[0];

  if (!notification || ["system-warning","stale-market-feed"].includes(input.kind)) return notification;
  const mode=input.data?.mode==="live"||input.kind==="live-order-update"?"Real":input.data?.mode==="paper"||input.kind.startsWith("paper-")?"Paper":"";
  const category=mode?"trade_fills":/threshold|stop-loss|target|disconnected/.test(input.kind)?"risk_events":"market_alerts";
  const delivery=await sendPushToUser(user.id,{title:(mode?mode+" · ":"")+input.title,body:input.body,tag:String(notification.id),url:input.actionUrl,category}).catch(()=>null);
  if(delivery?.sent){
    await update(
      "user_notifications",
      `id=eq.${String(notification.id)}&owner_id=eq.${user.id}`,
      { delivered_push_at: new Date().toISOString() },
    );
  }

  return notification;
}
