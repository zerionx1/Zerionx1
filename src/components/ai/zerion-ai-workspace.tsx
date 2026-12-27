"use client";
import { chartProfile } from "@/lib/ai/chart-profile";
import { useState, useRef } from "react";
const prompts = [
  "Summarize today's market conditions",
  "Check for a 1:3 setup or explain why to wait",
  "Review this chart and its risks",
  "Explain my strategy",
];
export function ZerionAIWorkspace() {
  const [rows, set] = useState<string[]>([]),
    [question, ask] = useState(""),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [left, count] = useState<number>(),
    [image, attach] = useState<string>();
  const profile = useRef<(number | null)[] | null>(null);
  const thread = useRef<string | undefined>(undefined);
  async function send() {
    const message = question.trim() || (image ? prompts[2] : "");
    if (!message || busy) return;
    wait(true);
    warn("");
    try {
      const r = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message,
          image,
          profile: image ? profile.current : null,
          threadId: thread.current,
        }),
      });
      const b = await r.json();
      if (!r.ok) {
        warn(b.error?.message || "Try again later.");
        return;
      }
      thread.current = b.data.threadId;
      count(b.data.remaining);
      set((old) => [
        ...old,
        message + (image ? " · Chart attached" : ""),
        b.data.result.message,
      ]);
      ask("");
      attach(undefined);
    } catch {
      warn("Connection interrupted. Check your network.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="z-library">
      <section className="z-card space-y-4">
        <h2>Trading assistant</h2>
        <p>
          GPT-OSS 120B ·{" "}
          {left === undefined ? "30 requests daily" : left + " requests left"} ·
          Resets at midnight IST
        </p>
        <div className="flex flex-wrap gap-3">
          {prompts.map((p) => (
            <button className="z-control" key={p} onClick={() => ask(p)}>
              {p}
            </button>
          ))}
        </div>
      </section>
      <div aria-live="polite" className="space-y-4">
        {rows.map((text, i) => (
          <article className="z-card whitespace-pre-wrap break-words" key={i}>
            <strong>{i % 2 ? "Zerion" : "You"}</strong>
            <p>{text}</p>
          </article>
        ))}
      </div>
      <section className="z-card space-y-3">
        <textarea
          className="w-full"
          rows={3}
          maxLength={3000}
          disabled={busy}
          value={question}
          onChange={(e) => ask(e.target.value)}
          placeholder="Ask about a setup, market or indicator…"
          aria-label="Trading question"
        />
        <p>
          Chart images go to Cloudflare for analysis. Crop to the price plot
          only. If vision is offline, only the approximate shape is analysed.
          Verify prices before trading.
        </p>
        {image ? (
          <button disabled={busy} onClick={() => attach(undefined)}>
            Remove chart ×
          </button>
        ) : (
          <input
            aria-label="Attach chart"
            type="file"
            disabled={busy}
            accept="image/jpeg,image/png,image/webp"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              if (
                f.size > 8000000 ||
                !["image/jpeg", "image/webp", "image/png"].includes(f.type)
              )
                return warn("Use a PNG, WebP or JPEG under 8 MB.");
              wait(true);
              warn("");
              try {
                const bitmap = await createImageBitmap(f),
                  canvas = document.createElement("canvas"),
                  scale = Math.min(
                    1,
                    1500 / Math.max(bitmap.width, bitmap.height),
                  );
                canvas.width = bitmap.width * scale;
                canvas.height = bitmap.height * scale;
                canvas
                  .getContext("2d")!
                  .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
                bitmap.close();
                const sample = document.createElement("canvas");
                sample.width = 384;
                sample.height = 224;
                const context = sample.getContext("2d")!;
                context.drawImage(canvas, 0, 0, 384, 224);
                profile.current = chartProfile(
                  context.getImageData(0, 0, 384, 224).data,
                  384,
                  224,
                );
                attach(canvas.toDataURL("image/jpeg", 0.86).split(",")[1]);
              } catch {
                warn("Couldn't read that image.");
              } finally {
                wait(false);
              }
            }}
          />
        )}
        {error && <p role="alert">{error}</p>}
        <button
          className="z-solid"
          disabled={busy || left === 0 || (!question.trim() && !image)}
          onClick={() => void send()}
        >
          {busy ? "Working…" : "Ask Zerion"}
        </button>
      </section>
    </div>
  );
}
