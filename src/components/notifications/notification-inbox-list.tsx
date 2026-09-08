"use client";

import Link from "next/link";
import { BellRing, CheckCircle2, RefreshCw, ShieldAlert, TrendingDown, TrendingUp } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

type NotificationRow = {
  id: string;
  title: string;
  body: string;
  kind?: string;
  priority?: string;
  action_url?: string | null;
  event_key?: string | null;
  opportunity_id?: string | null;
  event_data?: Record<string, unknown> | null;
  read_at?: string | null;
  created_at: string;
};

function rowKey(row: NotificationRow) {
  return row.event_key || row.opportunity_id || `${row.kind}:${row.title}:${row.body}`;
}
function iconFor(row: NotificationRow) {
  const side = String(row.event_data?.direction ?? row.event_data?.side ?? "").toLowerCase();
  if (side === "buy" || side === "long") return TrendingUp;
  if (side === "sell" || side === "short") return TrendingDown;
  if (String(row.kind ?? "").includes("feed") || String(row.kind ?? "").includes("disconnect")) return ShieldAlert;
  if (String(row.kind ?? "").includes("order")) return CheckCircle2;
  return BellRing;
}
function uniqueRows(rows: NotificationRow[]) {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = rowKey(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function NotificationInboxList() {
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (showBusy = false) => {
    if (showBusy) setBusy(true);
    try {
      const response = await fetch("/api/notifications/inbox", { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error?.message ?? "Notification inbox unavailable");
      setRows(uniqueRows((body.data?.notifications ?? []) as NotificationRow[]));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Notification inbox unavailable");
    } finally {
      if (showBusy) setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 5000);
    const onVisibility = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [load]);

  const unread = useMemo(() => rows.filter((row) => !row.read_at).length, [rows]);

  async function markRead(id: string) {
    await fetch("/api/notifications/inbox", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => {});
    setRows((current) => current.map((row) => row.id === id ? { ...row, read_at: new Date().toISOString() } : row));
  }

  async function markAllRead() {
    const now = new Date().toISOString();
    setRows((current) => current.map((row) => ({ ...row, read_at: row.read_at ?? now })));
    await fetch("/api/notifications/inbox", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ all: true }),
    }).catch(() => {});
  }

  return (
    <section className="zx-notification-inbox">
      <div className="zx-notification-inbox__head">
        <div>
          <span className="x1-kicker">ALL NOTIFICATIONS</span>
          <h3>Same inbox as the bell</h3>
          <p>Everything visible in the bell is listed here too. The inbox refreshes automatically every 5 seconds.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {unread > 0 ? <button className="zx-secondary-action" onClick={() => void markAllRead()}>Mark all read ({unread})</button> : null}
          <button className="zx-secondary-action" disabled={busy} onClick={() => void load(true)}><RefreshCw className="mr-2 h-4 w-4" />{busy ? "Refreshing…" : "Refresh"}</button>
        </div>
      </div>
      {error ? <div className="zx-agent-message"><ShieldAlert className="mr-2 inline h-4 w-4" />{error}</div> : null}
      <div className="zx-notification-inbox__list">
        {rows.map((row) => {
          const Icon = iconFor(row);
          const href = row.action_url || "/dashboard/notifications";
          const created = Number.isFinite(Date.parse(row.created_at)) ? new Date(row.created_at).toLocaleString() : "";
          return (
            <article key={row.id} className={`zx-notification-row ${row.read_at ? "" : "is-unread"}`}>
              <div className="zx-notification-row__icon"><Icon className="h-5 w-5" /></div>
              <div className="zx-notification-row__body">
                <strong>{row.title}</strong>
                <p>{row.body}</p>
              </div>
              <div className="zx-notification-row__meta">
                <span>{row.priority ?? "normal"}</span>
                <span>{created}</span>
                <Link href={href} onClick={() => void markRead(row.id)}>Open</Link>
              </div>
            </article>
          );
        })}
        {!rows.length && !busy ? <div className="zx-position-empty">No notifications yet.</div> : null}
      </div>
    </section>
  );
}
