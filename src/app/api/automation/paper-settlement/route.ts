import { executableQuote } from "@/lib/market-data/executable-quote";
import { quoteStore } from "@/lib/market/quote-store";
import { adminInsert, adminRest, adminSelect } from "@/lib/supabase/admin-rest";
import { fail, ok } from "@/lib/security/api-response";

type Row = Record<string, unknown>;
function allowed(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  return Boolean(
    secret && request.headers.get("authorization") === `Bearer ${secret}`,
  );
}
function n(v: unknown) {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}
function trigger(row: Row, price: number) {
  const qty = n(row.quantity),
    sl = n(row.stop_loss),
    tp = n(row.target_price);
  if (!qty || !price) return null;
  if (qty > 0) {
    if (sl > 0 && price <= sl) return { reason: "stop-loss", price };
    if (tp > 0 && price >= tp) return { reason: "target", price };
  } else {
    if (sl > 0 && price >= sl) return { reason: "stop-loss", price };
    if (tp > 0 && price <= tp) return { reason: "target", price };
  }
  return null;
}

async function run(request: Request) {
  if (!allowed(request))
    return fail("UNAUTHORIZED", "Cron authorization required", 401);
  try {
    const rows = await adminSelect(
      "paper_positions",
      "quantity=neq.0&select=id,owner_id,account_id,symbol,market,instrument_id,quantity,average_price,mark_price,paper_rate,stop_loss,target_price&limit=500",
    );
    let quotes = 0,
      settled = 0;
    const errors: string[] = [];
    const cache = new Map<string, Awaited<ReturnType<typeof quoteStore.get>>>();
    for (const row of rows) {
      const instrument = String(row.instrument_id ?? row.symbol ?? "").trim();
      // Account-specific FX prices cannot be shared across owners by this scanner.
      if (!instrument || row.market === "forex") continue;
      let quote = cache.get(instrument);
      if (quote === undefined) {
        quote = await quoteStore.get(instrument).catch(() => null);
        cache.set(instrument, quote);
      }
      if (!executableQuote(quote, row.instrument_id ? instrument : undefined))
        continue;
      quotes += 1;
      const hit = trigger(
        row,
        Number(quote.price) * Number(row.paper_rate ?? 1),
      );
      if (!hit) continue;
      try {
        const result = await adminRest<Row[]>("rpc/settle_paper_position", {
          method: "POST",
          body: JSON.stringify({
            p_position_id: String(row.id),
            p_exit_price: hit.price,
            p_reason: hit.reason,
          }),
        });
        const done = result?.[0];
        if (!done?.settled) continue;
        settled += 1;
        await adminInsert(
          "user_notifications",
          {
            owner_id: row.owner_id,
            kind:
              hit.reason === "target"
                ? "target-reached"
                : "stop-loss-triggered",
            title: `${String(row.symbol)} paper ${hit.reason === "target" ? "target reached" : "stop loss triggered"}`,
            body: `Paper position closed automatically at ${hit.price}.`,
            priority: hit.reason === "target" ? "normal" : "high",
            event_key: `paper-auto-settle:${String(row.id)}:${String(done.closed_at ?? "done")}`,
            action_url: "/dashboard/paper/history",
            event_data: {
              positionId: row.id,
              symbol: row.symbol,
              reason: hit.reason,
              exitPrice: hit.price,
              realizedPnl: done.realized_pnl ?? null,
            },
          },
          "return=minimal",
        ).catch(() => []);
      } catch (error) {
        errors.push(`${String(row.symbol)}: settlement unavailable`);
      }
    }
    return ok({
      checked: rows.length,
      quotes,
      settled,
      errors: errors.slice(0, 10),
      settledAt: new Date().toISOString(),
    });
  } catch (error) {
    return fail(
      "PAPER_SETTLEMENT_FAILED",
      "Paper settlement temporarily unavailable",
      500,
    );
  }
}
export const GET = run;
export const POST = run;
