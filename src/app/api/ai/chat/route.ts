import {chartAnswer} from "@/lib/ai/chart-answer";
import { ok, fail } from "@/lib/security/api-response";
import { currentUser, insert, select } from "@/lib/supabase/rest";
import { adminRest } from "@/lib/supabase/admin-rest";
import { quoteStore } from "@/lib/market/quote-store";
import { ZERION_CORE_SCAN_SYMBOLS as coreSymbols } from "@/lib/agents/scan-universe";

export const maxDuration = 55;
export async function GET(){
 const user=await currentUser().catch(()=>null);
 if(!user)return fail("AUTH","Sign in again.",401);
 const day=new Date(Date.now()+19800000).toISOString().slice(0,10);
 const history=await Promise.all([
 select("ai_messages","owner_id=eq."+user.id+"&select=role,content,thread_id,created_at&role=in.(user,assistant)&order=created_at.desc&limit=40"),
 adminRest<{used:number}[]>("trading_ai_daily?owner_id=eq."+user.id+"&day=eq."+day+"&select=used")
 ]).catch(()=>null);
 if(!history)return fail("HISTORY","Chat history could not be loaded.",503);
 const [rows,usage]=history;
 const threadId=rows[0]?.thread_id;
 return ok({threadId,messages:rows.filter(m=>m.thread_id===threadId).reverse(),remaining:Math.max(0,30-(usage[0]?.used??0))});
}
export async function POST(request: Request) {
  const user = await currentUser().catch(() => null);
  if (!user) return fail("AUTH", "Sign in again.", 401);
  const body = await request.json().catch(() => null);
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  const image = body?.image;
  const setup=Boolean(image && /entry|target|trade|setup|\bsl\b|buy|sell|ट्रेड|एंट्री|टारगेट/i.test(message));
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
          message:message+"\nFor greetings reply briefly. For education, answer the specific question with one short example. For direction, lead with bullish, bearish or range-bound and one price condition, using only available evidence. Never present an uncalibrated percentage. Use the prior messages for follow-ups. "+(setup?"":"For ordinary questions do not force an order setup. ")+"\nTrading only. Answer the exact question in under 100 words, plain text. For uploaded charts read symbol, interval and axis yourself, use the native quote currency and distinguish screenshot from current price. No generic checklists or requests for user-supplied analysis. Give direction, conditional entry, SL, target and invalidation on separate lines only if supported by visible levels and reward/risk at least 3. Otherwise say WAIT and the one missing trigger. Never invent a level or claim execution. Orders require explicit review in Ideas."+(setup&&image?" Use this exact 5 line format with bare decimal numbers in chart units. Line 1 BUY or SELL. Line 2 Trigger: condition. Line 3 Entry: number. Line 4 SL: number. Line 5 Target: number. Otherwise one line WAIT with reason. Do not stretch a target to force a setup.":""),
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
    if(setup&&!limited)data.answer=chartAnswer(String(data.answer));
    if (limited)
      data.answer =
        "Shape estimate only · Image labels and prices could not be read.\n" +
        data.answer;
    const stored=await insert(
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
      saved: Boolean(stored),remaining: 30 - used,
    });
  } catch {
    return fail("OFFLINE", "Unable to reach trading AI. Try again later.", 503);
  }
}
