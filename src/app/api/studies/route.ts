import {measured} from "@/lib/observability/route-metrics";
import { z } from "zod";
import { currentUser, select, insert } from "@/lib/supabase/rest";
import { fail, ok } from "@/lib/security/api-response";
import { loadMarketCandles } from "@/lib/market-data/candle-service";
import { rules, studyPlot, validSetting } from "@/lib/strategy/chart-rules";
import { simulate, closedBars } from "@/lib/strategy/run-study";
import { consumeQuota } from "@/lib/billing/quotas";
const times = {
  "1m": 1,
  "3m": 3,
  "5m": 5,
  "15m": 15,
  "30m": 30,
  "1h": 60,
  "1d": 1440,
};
const schema = z.object({
  instrument: z
    .string()
    .min(3)
    .max(130)
    .regex(/^(upstox|forex|coindcx|coindcx-futures):[^%&?#]+$/),
  tf: z.enum(["1m", "3m", "5m", "15m", "30m", "1h", "1d"]),
});
const run = schema.extend({
  id: z.string().max(100),
  symbol: z.string().max(110),
  currency: z.string().max(12),
  from: z.string().date(),
  to: z.string().date(),
  capital: z.number().positive().max(1e10),
  fee: z.number().min(0).max(500),
  slip: z.number().min(0).max(500),
  allocation: z.number().positive().max(100),
  horizon: z.number().int().min(1).max(200),
  short: z.boolean(),
  step: z.number().positive().max(1000000),
});
async function library(uid: string) {
  const pref = await select(
    "user_documents",
    "owner_id=eq." + uid + "&kind=eq.chart-rules-v1&limit=1",
  );
  const payload = (pref[0]?.payload ?? {}) as { items?: unknown[] };
  return (payload.items ?? []).filter(validSetting);
}
async function handleGET(request: Request) {
  const u = await currentUser().catch(() => null);
  if (!u) return fail("AUTH", "Sign in again.", 401);
  const q = new URL(request.url).searchParams;
  if (q.has("history")) {
    const rows = await select(
      "user_documents",
      "owner_id=eq." +
        u.id +
        "&kind=like.study-report-*&select=payload&order=updated_at.desc&limit=25",
    ).catch(() => null);
    if (!rows) return fail("REPORTS", "Could not load saved backtests.", 503);
    return ok({ reports: rows.map((x) => x.payload) });
  }
  if (!q.has("instrument"))
    return ok({
      rules: rules.map(([name, detail], rule) => ({ name, detail, rule })),
    });
  const input = schema.safeParse(Object.fromEntries(q));
  if (!input.success) return fail("INPUT", "Select an instrument", 400);
  const { instrument, tf } = input.data;
  try {
    const [data, items] = await Promise.all([
      loadMarketCandles(instrument, tf, 1200, "user"),
      library(u.id).catch(() => null),
    ]);
    const bars = closedBars(data.candles, times[tf] * 60000);
    const plots =
      items
        ?.filter((s) => !s.hidden && (!s.chart || s.chart === instrument))
        .slice(0, 20)
        .map((s) => studyPlot(bars, s)) ?? [];
    return ok({
      candles: data.candles,
      plots,
      times: bars.map((b) => Date.parse(b.time)),
      studiesReady: !!items,
    });
  } catch {
    return fail("CHART", "Chart data unavailable", 503);
  }
}
async function handlePOST(request: Request) {
  const u = await currentUser().catch(() => null);
  if (!u) return fail("AUTH", "Sign in again.", 401);
  const input = run.safeParse(await request.json().catch(() => null));
  if (!input.success || input.data.from > input.data.to)
    return fail("INPUT", "Check dates, capital, allocation and costs", 400);
  const a = input.data;
  const items = await library(u.id).catch(() => null);
  if (!items) return fail("RULES", "Could not load installed strategies.", 503);
  const study = items.find(
    (x) => x.id === a.id && (!x.chart || x.chart === a.instrument),
  );
  if (!study)
    return fail(
      "RULE",
      "Install this rule for the selected instrument first",
      409,
    );
  const data = await loadMarketCandles(a.instrument, a.tf, 1200, "user").catch(
    () => null,
  );
  const start = Date.parse(a.from + "T00:00:00+05:30"),
    end = Date.parse(a.to + "T00:00:00+05:30") + 86400000;
  const bars = closedBars(data?.candles ?? [], times[a.tf] * 60000).filter(
    (x) => Date.parse(x.time) >= start && Date.parse(x.time) < end,
  );
  if (bars.length < Math.max(50, study.slow + 2))
    return fail(
      "HISTORY",
      "Not enough closed candles in range. Try another interval or date range.",
      422,
    );
  if (study.rule === 6 && !bars.some((b) => Number(b.volume) > 0))
    return fail("VOLUME", "VWMA requires volume data.", 422);
  try {
    await consumeQuota("backtest", 1);
  } catch {
    return fail("QUOTA", "Backtest credit unavailable", 429);
  }
  const summary = simulate(bars, study, a);
  const report = {
    ...summary,
    trades: summary.trades.slice(-40),
    name: study.name,
    rule: study.rule,
    fast: study.fast,
    slow: study.slow,
    ...a,
    first: bars[0]?.time,
    last: bars.at(-1)?.time,
    candles: bars.length,
    created: new Date().toISOString(),
  };
  const saved = await insert("user_documents", {
    owner_id: u.id,
    kind: "study-report-" + crypto.randomUUID(),
    payload: report,
  }).catch(() => null);
  if (!saved)
    return fail(
      "SAVE",
      "The simulation finished but the report could not be saved.",
      503,
    );
  return ok(report, 201);
}

export const GET=measured("studies.get",handleGET);

export const POST=measured("studies.post",handlePOST);
