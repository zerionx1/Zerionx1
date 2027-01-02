import { currentUser, AuthenticationRequiredError } from "@/lib/supabase/rest";
import {
  credentials,
  Denied,
  OandaMarketDataProvider,
  symbol,
} from "@/lib/market-data/providers/oanda/adapter";
import { Changed, change, connect, load } from "@/lib/brokers/oanda-store";
import { permitted, setup } from "@/lib/brokers/oanda-plan";
import { fail, ok } from "@/lib/security/api-response";
export const dynamic = "force-dynamic";
async function handle(req: Request) {
  try {
    const { id } = await currentUser();
    const url = new URL(req.url);
    const post = req.method === "POST";
    if (
      post &&
      !req.headers.get("content-type")?.startsWith("application/json")
    )
      return fail("FORMAT", "JSON required");
    const body = post ? await req.json() : {};
    const d = await load(id);
    if (post && body.action === "connect") {
      if (d) return fail("LINKED", "Disconnect the saved account first.", 409);
      const parsed = credentials.safeParse(body);
      if (!parsed.success)
        return fail("INVALID", "Check the OANDA account ID and access token.");
      const api = new OandaMarketDataProvider(parsed.data);
      await Promise.all([api.summary(), api.instruments()]);
      await connect(id, parsed.data);
      return ok({ connected: true });
    }
    if (!d)
      return post
        ? fail("UNLINKED", "Connect OANDA first.")
        : ok({ connected: false });
    const api = new OandaMarketDataProvider(d.auth);
    if (post) {
      if (body.revision !== d.revision) throw new Changed();
      if (body.action === "disconnect") {
        await change(d, true);
        return ok({ connected: false });
      }
      if (body.action === "stop") {
        delete d.plan;
        await change(d);
        return ok({ stopped: true });
      }
      if (
        body.action !== "schedule" ||
        d.auth.environment !== "practice" ||
        body.consent !== true
      )
        return fail(
          "DISABLED",
          "Only authorised practice plans are supported.",
          403,
        );
      if (d.plan)
        return fail("ACTIVE", "Remove the current plan before replacing it.");
      const p = setup.safeParse(body);
      if (!p.success || p.data.end <= Date.now())
        return fail("PLAN", "Check the time window, size and order levels.");
      const [s, list] = await Promise.all([api.summary(), api.instruments()]);
      const i = list.find((x) => x.name === p.data.instrument);
      if (
        !i ||
        !permitted(p.data, i, s.currency) ||
        !(Number(s.marginAvailable) >= p.data.capital)
      )
        return fail(
          "LIMIT",
          "Check quote currency, available margin, precision, capital and total risk.",
        );
      d.plan = {
        ...p.data,
        count: 0,
        armed: false,
        result: "Waiting for the price to move away before entry",
      };
      await change(d);
      return ok({ scheduled: true });
    }
    const name = url.searchParams.get("instrument");
    if (name) {
      if (
        !symbol.safeParse(name).success ||
        url.searchParams.get("connection") !== d.connection
      )
        throw new Changed();
      if (url.searchParams.has("stream")) {
        const signal = AbortSignal.any([
          req.signal,
          AbortSignal.timeout(24000),
        ]);
        return new Response(await api.stream(name, signal), {
          headers: {
            "Content-Type": "application/x-ndjson",
            "Cache-Control": "private,no-store,no-transform",
          },
        });
      }
      const [bars, quote] = await Promise.all([
        api.historical(name),
        api.snapshot(name),
      ]);
      return ok({ bars, quote });
    }
    const meta = {
      revision: d.revision,
      connection: d.connection,
      masked: "•••" + d.auth.account.slice(-3),
      environment: d.auth.environment,
      plan: d.plan,
    };
    try {
      const [s, list] = await Promise.all([api.summary(), api.instruments()]);
      return ok({
        ...meta,
        connected: true,
        currency: s.currency,
        balance: s.balance,
        margin: s.marginAvailable,
        pnl: s.unrealizedPL,
        open: s.openTradeCount,
        precision: Object.fromEntries(
          list.map((i) => [i.name, i.displayPrecision]),
        ),
        instruments: list.map((i) => i.name).sort(),
      });
    } catch (e) {
      return ok({
        ...meta,
        connected: false,
        issue:
          e instanceof Denied
            ? "Reconnect required"
            : "Verification unavailable • retry",
      });
    }
  } catch (e) {
    if (e instanceof AuthenticationRequiredError)
      return fail("AUTH_REQUIRED", "Sign in to Zerion.", 401);
    if (e instanceof Changed)
      return fail(
        "CHANGED",
        "Account or plan changed. Refresh before continuing.",
        409,
      );
    if (e instanceof Denied)
      return fail(
        "OANDA_ACCESS",
        "OANDA denied access. Check account ID, environment and token.",
        403,
      );
    return fail(
      "OANDA_UNAVAILABLE",
      "Could not verify OANDA or save changes. Refresh before retrying.",
      503,
    );
  }
}
export { handle as GET, handle as POST };
