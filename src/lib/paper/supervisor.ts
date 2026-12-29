import "server-only";
import { adminRest, adminSelect } from "@/lib/supabase/admin-rest";
import { quoteStore } from "@/lib/market/quote-store";
import { executableQuote } from "@/lib/market-data/executable-quote";
import { verifiedSetup } from "@/lib/agents/high-probability";
import { eligible } from "@/lib/agents/eligible";
import { paperSize } from "@/lib/agents/size";
import type { MarketQuote } from "@/types/market";
type Row = Record<string, unknown>;
export const instruments = [
  "upstox:NSE_INDEX|Nifty 50",
  "upstox:NSE_INDEX|Nifty Bank",
  "coindcx:B-BTC_USDT",
  "coindcx:B-ETH_USDT",
  "coindcx:B-SOL_USDT",
];
function rateKey(key: string) {
  return key.startsWith("forex:")
    ? "forex:USDINR"
    : key.startsWith("coindcx:")
      ? "coindcx:B-USDT_INR"
      : "";
}
async function prices(keys: string[]) {
  const ids = Array.from(
    new Set(keys.flatMap((k) => [k, rateKey(k)]).filter(Boolean)),
  );
  const quotes = new Map<string, MarketQuote>();
  if (ids.length)
    for (const q of await quoteStore.list(ids, "scanner"))
      if (executableQuote(q)) quotes.set(q.instrumentId, q);
  return (k: string) => ({
    q: quotes.get(k),
    fx: rateKey(k) ? quotes.get(rateKey(k))?.price : 1,
  });
}
export async function arm(
  owner: string,
  account: string,
  idea: Row,
  units?: number,
  window?: Row,
) {
  const plan = (idea.analysis as { tradePlan: Row }).tradePlan;
  const instrument = String(plan.instrumentId);
  if (
    !instruments.includes(instrument) ||
    !verifiedSetup(idea.analysis) ||
    !eligible(idea, true)
  )
    throw Error("setup");
  const deadline = Math.min(
    Date.parse(String(idea.expires_at)),
    Date.parse(String(idea.generated_at)) + 600000,
    window ? Date.parse(String(window.ends_at)) : Infinity,
  );
  const [load, positions, accounts, policies] = await Promise.all([
    prices([instrument]),
    adminSelect(
      "paper_positions",
      "owner_id=eq." + owner + "&quantity=neq.0&select=instrument_id,symbol",
    ),
    adminSelect("paper_accounts", "id=eq." + account + "&owner_id=eq." + owner),
    adminSelect(
      "trading_risk_controls",
      "owner_id=eq." + owner + "&mode=eq.paper",
    ),
  ]);
  const a = accounts[0],
    policy = policies[0];
  if (
    positions.some(
      (p) => p.instrument_id === instrument || p.symbol === idea.symbol,
    ) ||
    a?.currency !== "INR" ||
    (window &&
      Date.parse(String(a.reset_at)) > Date.parse(String(window.created_at)))
  )
    throw Error("account");
  const { q, fx } = load(instrument);
  const sl = Number(plan.stopLoss),
    tp = Number((plan.targets as number[])[0]),
    entry = Number(plan.entry);
  if (
    !executableQuote(q, instrument) ||
    !fx ||
    q.price <= Math.min(sl, tp) ||
    q.price >= Math.max(sl, tp) ||
    !(deadline > Date.now())
  )
    throw Error("quote");
  const step = instrument.startsWith("upstox:") ? 1 : 0.000001;
  const size = paperSize(
    entry,
    sl,
    fx,
    Number(a.equity),
    Math.min(
      Number(a.buying_power),
      Number(policy?.max_total_exposure ?? Infinity),
      Number(window?.capital ?? Infinity),
    ),
    Number(policy?.risk_per_trade_pct ?? 1),
    Math.min(
      Number(policy?.max_loss_per_trade ?? Infinity),
      Number(window?.loss_cap ?? Infinity),
    ),
    step,
  );
  const qty = units ?? size?.quantity;
  if (
    !size ||
    !qty ||
    qty > size.quantity ||
    qty < step ||
    (step === 1 && !Number.isInteger(qty))
  )
    throw Error("size");
  const [receipt] = await adminRest<Row[]>("paper_retests", {
    method: "POST",
    body: JSON.stringify({
      owner_id: owner,
      account_id: account,
      window_id: window?.id,
      idea_id: idea.id,
      instrument,
      symbol: idea.symbol,
      market:
        step === 1
          ? "indian-index"
          : instrument.startsWith("forex:")
            ? "forex"
            : "crypto",
      side: plan.side,
      qty,
      entry,
      sl,
      tp,
      last_price: q.price,
      last_at: q.timestamp,
      expires_at: new Date(deadline).toISOString(),
    }),
  });
  return receipt;
}
export async function supervisePaper() {
  const [waiting, positions] = await Promise.all([
    adminSelect(
      "paper_retests",
      "state=eq.waiting&select=id,instrument&order=last_at&limit=500",
    ),
    adminSelect(
      "paper_positions",
      "quantity=neq.0&or=(stop_loss.not.is.null,target_price.not.is.null)&select=id,instrument_id,opened_at,market&order=trail_time.asc.nullsfirst&limit=500",
    ),
  ]);
  // Never substitute another user's FX connection for an account-specific quote.
  const protectedRows = positions.filter(
    (p) => p.instrument_id && p.market !== "forex",
  );
  if (!waiting.length && !protectedRows.length) return;
  const load = await prices([
    ...waiting.map((w) => String(w.instrument)),
    ...protectedRows.map((p) => String(p.instrument_id)),
  ]);
  const jobs = [
    ...protectedRows.map((p) => async () => {
      const { q } = load(String(p.instrument_id));
      if (q)
        await adminRest("rpc/zx_guard", {
          method: "POST",
          body: JSON.stringify({
            pos_id: p.id,
            opened: p.opened_at,
            px: q.price,
            observed: q.timestamp,
          }),
        });
    }),
    ...waiting.map((w) => async () => {
      const { q, fx } = load(String(w.instrument));
      await adminRest("rpc/zx_retest", {
        method: "POST",
        body: JSON.stringify({
          watch_id: w.id,
          px: q?.price ?? null,
          observed: q?.timestamp ?? null,
          fx: fx ?? null,
        }),
      });
    }),
  ];
  for (let i = 0; i < jobs.length; i += 12) {
    const done = await Promise.allSettled(
      jobs.slice(i, i + 12).map((f) => f()),
    );
    if (done.some((d) => d.status === "rejected"))
      console.warn("paper_supervision_retry");
  }
}
export async function applyWindows(ideas: Row[]) {
  if (!ideas.length) return;
  const t = encodeURIComponent(new Date().toISOString());
  const windows = await adminSelect(
    "paper_windows",
    "active=eq.true&starts_at=lte." + t + "&ends_at=gt." + t,
  );
  for (const w of windows) {
    const idea = ideas.find(
      (i) =>
        (i.analysis as { tradePlan: Row }).tradePlan.instrumentId ===
          w.instrument &&
        Date.parse(String(i.generated_at)) >= Date.parse(String(w.starts_at)),
    );
    if (idea)
      await arm(
        String(w.owner_id),
        String(w.account_id),
        idea,
        undefined,
        w,
      ).catch(() => console.warn("paper_window_skipped"));
  }
}
