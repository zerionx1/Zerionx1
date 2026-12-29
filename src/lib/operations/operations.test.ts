// @vitest-environment node
import { it, expect, vi, afterEach } from "vitest";
import { tables, seal, unseal } from "./archive";
import { routeSpan, exportBatch } from "../observability/otlp";
import { POST } from "@/app/api/automation/operations/route";
import { GET } from "@/app/api/health/ready/route";
const db = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/admin-rest", () => ({ adminRest: db }));
const raw = JSON.stringify({
  version: 1,
  at: new Date().toISOString(),
  tables: Object.fromEntries(tables.map((k) => [k, []])),
}).replace(
  '"paper_orders":[]',
  '"paper_orders":[{"price":123456789.123456789}]',
);
const key = "bc".repeat(32);
afterEach(() => {
  vi.unstubAllEnvs();
  db.mockReset();
});
it("preserves precision through an encrypted roundtrip", () => {
  const a = seal(raw, key);
  expect(unseal(a, key)).toBe(raw);
  expect(a.iv).not.toBe(seal(raw, key).iv);
  expect(JSON.stringify(a)).not.toContain("paper_orders");
});
it("rejects tampering, key mismatch and incomplete snapshots", () => {
  const a = seal(raw, key);
  expect(() => unseal({ ...a, at: "2000" }, key)).toThrow();
  expect(() => unseal({ ...a, body: "AAA" }, key)).toThrow();
  expect(() => unseal(a, "ad".repeat(32))).toThrow();
  expect(() => seal(raw.replace("paper_orders", "secrets"), key)).toThrow();
});
const send = (token: string, job = "archive", body?: string) =>
  POST(
    new Request("https://example.org/api/automation/operations?job=" + job, {
      method: "POST",
      headers: { authorization: "Bearer " + token },
      body,
    }),
  );
it("permits no access on absent or mismatched tokens", async () => {
  vi.stubEnv("ZX_OPS_TOKEN", "");
  expect((await send("")).status).toBe(401);
  vi.stubEnv("ZX_OPS_TOKEN", key);
  expect((await send("ab".repeat(32))).status).toBe(401);
  expect(db).not.toHaveBeenCalled();
});
it("checks a stored snapshot without returning plaintext or writing over accounts", async () => {
  vi.stubEnv("ZX_OPS_TOKEN", "ab".repeat(32));
  vi.stubEnv("ZX_ARCHIVE_KEY", key);
  db.mockResolvedValueOnce(raw);
  const blob = await (await send("ab".repeat(32))).text();
  const check = await send("ab".repeat(32), "verify", blob);
  expect(await check.json()).toEqual({
    verified: true,
    at: JSON.parse(raw).at,
  });
  expect(db).toHaveBeenCalledTimes(1);
});
it("emits bounded OTLP metadata with nanosecond timestamps", () => {
  const span = routeSpan("automation/scan.post", 502, 22, "0".repeat(32));
  expect(span.traceId).toHaveLength(32);
  expect(BigInt(span.endTimeUnixNano) - BigInt(span.startTimeUnixNano)).toBe(
    22000000n,
  );
  expect(span.status.code).toBe(2);
  expect(exportBatch([span]).resourceSpans[0]?.scopeSpans[0]?.spans).toEqual([
    span,
  ]);
});
it("coalesces 100 simultaneous readiness calls and reports stale scans", async () => {
  db.mockResolvedValueOnce([
    { scanned_at: new Date(0).toISOString(), quotes: 2 },
  ]);
  const replies = await Promise.all(Array.from({ length: 100 }, () => GET()));
  expect(db).toHaveBeenCalledTimes(1);
  expect((await replies[0]!.json()).status).toBe("degraded");
});
