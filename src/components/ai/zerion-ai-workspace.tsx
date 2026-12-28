"use client";
import { chartProfile } from "@/lib/ai/chart-profile";
import { ArrowUp, ChartNoAxesCombined, ImagePlus, X } from "lucide-react";
import { useState, useRef, useEffect } from "react";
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
    [preview, setPreview] = useState<string>(),
    [image, attach] = useState<string>();
  const threadBox = useRef<HTMLDivElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const box = threadBox.current;
    if (!box) return;
    const answer = box.querySelector(".answer:last-child");
    box.scrollTop = answer
      ? box.scrollTop +
        answer.getBoundingClientRect().top -
        box.getBoundingClientRect().top
      : box.scrollHeight;
  }, [rows, busy, error]);
  const profile = useRef<(number | null)[] | null>(null);
  const thread = useRef<string | undefined>(undefined);
  async function send() {
    const message = question.trim() || (image ? prompts[2] : "");
    if (!message || busy || left === 0) return;
    wait(true);
    warn("");
    if(!image&&/\b(execute|place (?:a )?trade|trade karo|trade lo)\b/i.test(message)){
      try{
        const scan=await fetch("/api/agents/scan-now",{method:"POST"});
        if(!scan.ok)throw Error();
        set(old=>[...old,message,"Scan complete. Review eligible setups in Alerts. No order submitted."]);
        ask("");
      }catch{warn("Scan unavailable. No order submitted.")}finally{wait(false)}
      return;
    }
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
        if (r.status === 429) count(0);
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
    <div className="x-chat">
      <header>
        <span className="chat-mark">
          <ChartNoAxesCombined />
        </span>
        <div>
          <h1>Zerion AI</h1>
          <small>Trading assistant · GPT-OSS 120B</small>
        </div>
        <span className="chat-count" title="Resets at midnight IST">
          {left === undefined ? "30 / day" : left + " left"}
        </span>
      </header>
      <div
        ref={threadBox}
        className="chat-thread"
        role="log"
        aria-live="polite"
      >
        {!rows.length && (
          <section className="chat-start">
            <h2>What are you trading?</h2>
            <p>Ask about a market or attach a chart.</p>
            <div>
              {prompts.map((p, i) => (
                <button type="button" key={p} onClick={() => ask(p)}>
                  {
                    [
                      "Market today",
                      "Risk & reward",
                      "Review chart",
                      "Strategy help",
                    ][i]
                  }
                </button>
              ))}
            </div>
          </section>
        )}
        {rows.map((text, i) => (
          <article key={i} className={i % 2 ? "answer" : "question"}>
            <strong>{i % 2 ? "Zerion AI" : "You"}</strong>
            {i % 2 ? <Answer text={text} /> : <p>{text}</p>}
          </article>
        ))}
        {rows.length>0&&<a className="z-control" href="/dashboard/notifications">Review trade ideas</a>}
        {busy && <p role="status">Working…</p>}
        {error && <p role="alert">{error}</p>}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {image && (
          <div className="chat-preview">
            <img loading="lazy" decoding="async" alt="Attached chart" src={preview ?? "data:image/jpeg;base64," + image} />
            <button
              type="button"
              disabled={busy}
              aria-label="Remove chart"
              onClick={() => attach(undefined)}
            >
              <X size={19} />
            </button>
          </div>
        )}
        <div className="chat-composer">
          <button
            type="button"
            disabled={busy}
            aria-label="Attach chart"
            onClick={() => upload.current?.click()}
          >
            <ImagePlus size={22} />
          </button>
          <textarea
            rows={2}
            maxLength={3000}
            disabled={busy}
            value={question}
            onChange={(e) => ask(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                matchMedia("(pointer:fine)").matches
              ) {
                e.preventDefault();
                void send();
              }
            }}
            aria-label="Trading question"
            placeholder="Ask about a chart or setup…"
          />
          <button
            type="submit"
            onMouseDown={(e) => e.preventDefault()}
            aria-label="Send question"
            disabled={busy || left === 0 || (!question.trim() && !image)}
          >
            <ArrowUp size={22} />
          </button>
        </div>
        <input
          ref={upload}
          hidden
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
              setPreview(canvas.toDataURL("image/webp", 0.8));
              attach(canvas.toDataURL("image/jpeg", 0.86).split(",")[1]);
            } catch {
              warn("Couldn't read that image.");
            } finally {
              wait(false);
            }
          }}
        />
        <small>
          {image
            ? "Cropped chart sent to Cloudflare. If vision is offline, only shape is estimated."
            : "Remove private details before attaching charts. Limit resets at midnight IST."}
        </small>
      </form>
    </div>
  );
}

function Answer({ text }: { text: string }) {
  const parts = text
    .trim()
    .split(/\n+/)
    .flatMap((line) =>
      line.trim().split(/(?<=[.!?।])\s+(?=[A-Z0-9*\u0900-\u097f])/u),
    );
  return (
    <div className="zt-answer">
      {parts.filter(Boolean).map((part, i) => {
        const title = /^#+\s/.test(part),
          bullet = /^[-*•]\s/.test(part);
        const content = part
          .replace(/^(?:#+|[-*•])\s+/, "")
          .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
          .map((v, n) =>
            n % 2 ? (
              <strong key={n}>{v.replace(/^\*\*|\*\*$|^`|`$/g, "")}</strong>
            ) : (
              v
            ),
          );
        return title ? (
          <h3 key={i}>{content}</h3>
        ) : (
          <p key={i} data-bullet={bullet}>
            {content}
          </p>
        );
      })}
    </div>
  );
}
