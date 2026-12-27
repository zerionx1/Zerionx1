"use client";

import { BellRing, X } from "lucide-react";
import { useEffect, useState } from "react";

import {registerPush} from "@/components/mobile/register-push";
export function PushPermissionBanner() {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) return;

    if (Notification.permission === "default") setVisible(true);
  }, []);

  async function enable() {
    setBusy(true);
    setMessage("");
    try {
      await registerPush();
      setVisible(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Push notification setup failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!visible && !message) return null;

  return (
    <div className="fixed inset-x-3 bottom-24 z-40 mx-auto max-w-xl rounded-3xl border border-[#E6D8C3] bg-[#fff9fa] p-4 shadow-2xl backdrop-blur-xl lg:bottom-6">
      <div className="flex items-start gap-3">
        <span className="x1-menu-icon"><BellRing className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <strong>Enable Zerion market alerts</strong>
          <p className="mt-1 text-sm text-[#2F2A25]">
            Receive browser notifications when an enabled strategy or Zerion opportunity engine detects a qualifying market condition.
          </p>
          {message ? <p className="mt-2 text-xs text-[#2F2A25]">{message}</p> : null}
          <button type="button" onClick={() => void enable()} disabled={busy} className="zx-primary-action mt-3">
            {busy ? "Enabling…" : "Enable notifications"}
          </button>
        </div>
        <button type="button" aria-label="Dismiss notification prompt" onClick={() => { setVisible(false); setMessage(""); }} className="zx-page-back">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
