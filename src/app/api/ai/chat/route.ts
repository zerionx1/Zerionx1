import { ok, fail } from "@/lib/security/api-response";
import { currentUser, insert, select } from "@/lib/supabase/rest";
import { adminRest } from "@/lib/supabase/admin-rest";
import { quoteStore } from "@/lib/market/quote-store";
import { coreSymbols } from "@/config/core-symbols";

export const maxDuration = 55;
export async function POST(request: Request) {
  const user = await currentUser().catch(() => null);
  if (!user) return fail("AUTH", "Sign in again.", 401);
  const body = await request.json().catch(() => null);
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  const image = body?.image;
  if (
    !message ||
    message.length > 3000 ||
    (image != null &&
      (typeof image !== "string" ||
        image.length > 2800000 ||
        !/^\/9j\/[A-Za-z0-9+/]+=*$/.test(image)))
  )
    return fail("INPUT", "Send up to 3,000 characters and a JPEG under 2 MB.");
  const threadId =
    typeof body.threadId === "string" && /^[a-f0-9-]{36}$/i.test(body.threadId)
      ? body.threadId
      : crypto.randomUUID();
  const key = process.env.ZERION_AI_KEY;
  if (!key) return fail("OFFLINE", "Trading AI is offline.", 503);
  try {
    const used = await adminRest<number>("rpc/reserve_trading_ai", {
      method: "POST",
      body: JSON.stringify({ uid: user.id }),
    });
    if (!used)
      return fail("LIMIT", "30 requests used. Resets at midnight IST.", 429);
    const [quotes, history] = await Promise.all([
      Promise.race([
        quoteStore.list([...coreSymbols], "scanner").catch(() => []),
        new Promise<never[]>((resolve) => setTimeout(() => resolve([]), 6500)),
      ]),
      select(
        "ai_messages",
        "select=role,content&owner_id=eq." +
          user.id +
          "&thread_id=eq." +
          threadId +
          "&role=in.(user,assistant)&order=created_at.desc&limit=4",
      ).catch(() => []),
    ]);
    const snapshot = {
      now: new Date().toISOString(),
      quotes: quotes.map(({ symbol, price, timestamp, delayed }) => ({
        symbol,
        price,
        timestamp,
        delayed:
          delayed !== false || !(Date.now() - Date.parse(timestamp) < 60000),
      })),
    };
    const ask = (image: string | undefined, message: string) =>
      fetch("https://zerion-x1-trading.zerion-ai-64.workers.dev", {
        method: "POST",
        headers: {
          authorization: "Bearer " + key,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          message:message+"\nUse brief headings and one point per line. For a chart, separate visible evidence, trigger, risk, and invalidation. If the price or time is unclear ask for it and avoid guessing levels.",
          image,
          history: [...history].reverse(),
          snapshot,
        }),
        signal: AbortSignal.timeout(42000),
      });
    let res = await ask(image, message);
    let limited = false;
    if (image && res.status === 503) {
      const levels = body.profile;
      if (
        !Array.isArray(levels) ||
        levels.length !== 24 ||
        !levels.every(
          (x) => x === null || (Number.isInteger(x) && x >= 0 && x <= 100),
        )
      )
        return fail(
          "VISION",
          "Could not read this image. Crop to just the candles or ask in text.",
          503,
        );
      limited = true;
      res = await ask(
        undefined,
        "Vision is unavailable. Only discuss the rough shape of these unverified median edge heights across the crop from left to right (0 bottom, 100 top, null missing). These may include labels. Do not infer price, indicators, signals or trades. " +
          JSON.stringify(levels) +
          " Question: " +
          message,
      );
    }
    const data = await res.json();
    if (!res.ok || !data.answer) return fail("OFFLINE", "AI unavailable.", 503);
    if (limited)
      data.answer =
        "Shape estimate only · Image labels and prices could not be read.\n" +
        data.answer;
    await insert(
      "ai_messages",
      [
        { role: "user", content: message },
        { role: "assistant", content: data.answer },
      ].map((m, i) => ({
        ...m,
        thread_id: threadId,
        owner_id: user.id,
        payload: {},
        created_at: new Date(Date.now() + i).toISOString(),
      })),
    ).catch(() => null);
    return ok({
      threadId,
      result: { message: data.answer },
      remaining: 30 - used,
    });
  } catch {
    return fail("OFFLINE", "Unable to reach trading AI. Try again later.", 503);
  }
}
