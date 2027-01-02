import { adminRest } from "@/lib/supabase/admin-rest";
import { openBrokerSecret, sealBrokerSecret } from "./token-vault";
import {
  credentials,
  OandaMarketDataProvider,
  type Credentials,
} from "@/lib/market-data/providers/oanda/adapter";
import { type Plan, decide, permitted } from "./oanda-plan";
import { randomUUID } from "node:crypto";

type RecordData = { owner: string; auth: Credentials; plan?: Plan };
type Row = {
  id: string;
  owner_id: string;
  metadata: { revision: string; v20: string };
};
const base = "broker_connections?broker_key=eq.oanda";
export class Changed extends Error {}
function fields(data: RecordData) {
  return {
    updated_at: new Date().toISOString(),
    status: "connected",
    display_name: "OANDA",
    metadata: {
      provider: "oanda",
      revision: randomUUID(),
      scheduled:
        !!data.plan &&
        data.plan.count < data.plan.maxTrades &&
        data.plan.result !== "Check broker before resuming",
      expires: data.plan?.end ?? 0,
      v20: sealBrokerSecret(data),
    },
  };
}
function unpack(row: Row) {
  const data = openBrokerSecret<RecordData>(row.metadata.v20);
  if (data.owner !== row.owner_id) throw new Changed();
  return {
    ...data,
    auth: credentials.parse(data.auth),
    revision: row.metadata.revision,
    connection: row.id,
  };
}
export async function load(owner: string) {
  const [r] = await adminRest<Row[]>(
    base + "&owner_id=eq." + owner + "&limit=1",
  );
  return r ? unpack(r) : null;
}
export async function connect(owner: string, auth: Credentials) {
  await adminRest("broker_connections", {
    method: "POST",
    body: JSON.stringify({
      owner_id: owner,
      broker_key: "oanda",
      ...fields({ owner, auth }),
    }),
  });
}
export async function change(
  d: RecordData & { revision: string },
  drop = false,
) {
  const patch = fields({ owner: d.owner, auth: d.auth, plan: d.plan });
  const rows = await adminRest<Row[]>(
    base +
      "&owner_id=eq." +
      d.owner +
      "&metadata->>revision=eq." +
      encodeURIComponent(d.revision),
    drop
      ? { method: "DELETE" }
      : { method: "PATCH", body: JSON.stringify(patch) },
  );
  if (!rows?.length) throw new Changed();
  d.revision = patch.metadata.revision;
}
async function scan(row: Row) {
  const d = unpack(row),
    p = d.plan;
  if (
    !p ||
    d.auth.environment !== "practice" ||
    Date.now() < p.start ||
    Date.now() >= p.end ||
    p.count >= p.maxTrades ||
    p.result === "Check broker before resuming"
  )
    return;
  const api = new OandaMarketDataProvider(d.auth);
  const [s, instruments] = await Promise.all([
    api.summary(),
    api.instruments(),
  ]);
  const info = instruments.find((i) => i.name === p.instrument);
  if (
    !info ||
    !permitted(p, info, s.currency) ||
    s.pendingOrderCount ||
    s.openTradeCount ||
    !(Number(s.marginAvailable) >= p.capital)
  )
    return;
  const q = await api.snapshot(p.instrument);
  if (!q) return;
  const order = decide(p, q, Date.now(), info.displayPrecision);
  if (!order) return;
  if (order === "arm") {
    p.armed = true;
    p.result = "Waiting for entry";
    await change(d);
    return;
  }
  // Reserve before sending. An ambiguous broker response must never trigger a replay.
  p.count++;
  p.armed = false;
  p.result = "Check broker before resuming";
  await change(d);
  if (Date.now() >= p.end || Date.now() - Date.parse(q.time) >= 10000) {
    p.result = "Quote expired";
    await change(d);
    return;
  }
  p.result = await api.submitPractice(order);
  await change(d);
}
export async function scanPractice() {
  const rows = await adminRest<Row[]>(
    base +
      "&metadata->>scheduled=eq.true&metadata->>expires=gt." +
      Date.now() +
      "&order=id.asc",
  );
  for (let i = 0; i < rows.length; i += 4) {
    const results = await Promise.allSettled(rows.slice(i, i + 4).map(scan));
    if (results.some((r) => r.status === "rejected"))
      console.warn("oanda_practice_review");
  }
}
