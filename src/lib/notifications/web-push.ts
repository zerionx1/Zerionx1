import "server-only";
import webpush from "web-push";
import { adminRest, adminSelect } from "@/lib/supabase/admin-rest";
import { sendFirebase, firebaseConfig } from "./firebase";
import { safeEndpoint } from "./push-endpoint";
type Row = Record<string, unknown>;
type Audience = { prefs: Row[]; devices: Row[] };
export async function loadAudience(owners: string[]): Promise<Audience> {
  if (
    !owners.length ||
    !(
      (process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY &&
        process.env.WEB_PUSH_VAPID_PRIVATE_KEY) ||
      firebaseConfig()
    )
  )
    return { prefs: [], devices: [] };
  if (!owners.every((id) => /^[0-9a-f-]{36}$/i.test(id)))
    throw Error("Invalid notification owner");
  const ids = "owner_id=in.(" + owners.join(",") + ")";
  const [prefs, devices] = await Promise.all([
    adminSelect(
      "user_documents",
      ids + "&kind=eq.notifications&select=owner_id,payload",
    ),
    adminSelect(
      "push_subscriptions",
      ids + "&enabled=eq.true&select=id,owner_id,endpoint,p256dh,auth",
    ),
  ]);
  return { prefs, devices };
}
export async function sendPushToUser(
  ownerId: string,
  payload: {
    title: string;
    body: string;
    url?: string;
    tag?: string;
    category?: string;
  },
  audience?: Audience,
) {
  const pub = process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY,
    priv = process.env.WEB_PUSH_VAPID_PRIVATE_KEY;
  const configured = Boolean((pub && priv) || firebaseConfig());
  const empty = { sent: 0, failed: 0, configured };
  if (!configured) return empty;
  const prefs = audience
    ? audience.prefs.filter((p) => p.owner_id === ownerId)
    : await adminSelect(
        "user_documents",
        "owner_id=eq." +
          ownerId +
          "&kind=eq.notifications&select=payload&limit=1",
      );
  const settings = prefs[0]?.payload as Record<string, unknown> | undefined;
  if (
    settings?.push !== true ||
    settings[payload.category ?? "market_alerts"] === false
  )
    return empty;
  const rows = audience
    ? audience.devices.filter((p) => p.owner_id === ownerId)
    : await adminSelect(
        "push_subscriptions",
        "owner_id=eq." +
          ownerId +
          "&enabled=eq.true&select=id,endpoint,p256dh,auth",
      );
  const data = {
    title: payload.title,
    body: payload.body,
    url: payload.url ?? "/dashboard/notifications",
    tag: (payload.tag ?? "zerion-alert")
      .replace(/[^a-zA-Z0-9_-]/g, "-")
      .slice(-32),
  };
  let sent = 0,
    failed = 0;
  await Promise.all(
    rows.map(async (row) => {
      const endpoint = String(row.endpoint);
      try {
        if (endpoint.startsWith("fcm:"))
          await sendFirebase(endpoint.slice(4), data);
        else if (pub && priv && safeEndpoint(endpoint))
          await webpush.sendNotification(
            {
              endpoint,
              keys: { p256dh: String(row.p256dh), auth: String(row.auth) },
            },
            JSON.stringify(data),
            {
              TTL: 180,
              topic: data.tag,
              urgency: "high",
              timeout: 5000,
              vapidDetails: {
                subject:
                  process.env.WEB_PUSH_VAPID_SUBJECT ??
                  "https://zerionx1.vercel.app",
                publicKey: pub,
                privateKey: priv,
              },
            },
          );
        else return;
        sent++;
      } catch (e) {
        failed++;
        if (
          [404, 410].includes(Number((e as { statusCode?: number }).statusCode))
        )
          await adminRest(
            "push_subscriptions?id=eq." + row.id + "&owner_id=eq." + ownerId,
            { method: "PATCH", body: JSON.stringify({ enabled: false }) },
          ).catch(() => {});
      }
    }),
  );
  return { sent, failed, configured };
}
