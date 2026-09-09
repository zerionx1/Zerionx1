"use client";

import { useEffect, useRef } from "react";

export function ZerionCoreScanRuntime() {
  const busy = useRef(false);

  useEffect(() => {
    let stopped = false;

    const run = async () => {
      if (stopped || document.hidden || busy.current || !navigator.onLine) return;
      busy.current = true;
      try {
        await fetch("/api/agents/scan-now", {
          method: "POST",
          cache: "no-store",
        });
      } catch {
        // The next cycle retries. No noisy transport notification is emitted.
      } finally {
        busy.current = false;
      }
    };

    void run();
    const timer = window.setInterval(() => void run(), 30000);
    const visible = () => {
      if (!document.hidden) void run();
    };
    const online = () => void run();

    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", online);

    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", online);
    };
  }, []);

  return null;
}
