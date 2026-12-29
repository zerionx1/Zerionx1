import { timingSafeEqual } from "node:crypto";
import { adminRest } from "@/lib/supabase/admin-rest";
import { seal, unseal } from "@/lib/operations/archive";
import { exportBatch } from "@/lib/observability/otlp";
export const runtime = "nodejs";
export const maxDuration = 25;
export async function POST(request: Request) {
  const secret = process.env.ZX_OPS_TOKEN;
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  if (
    !secret ||
    secret.length < 32 ||
    actual.length !== expected.length ||
    !timingSafeEqual(actual, expected)
  )
    return new Response(null, { status: 401 });
  const key = process.env.ZX_ARCHIVE_KEY ?? "";
  const job = new URL(request.url).searchParams.get("job");
  const options = {
    method: "POST",
    body: "{}",
    signal: AbortSignal.timeout(12000),
  };
  const json = (result: unknown) =>
    Response.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  try {
    if (job === "trace")
      return json(
        exportBatch(await adminRest<unknown[]>("rpc/zx_trace_batch", options)),
      );
    if (job === "archive") {
      const raw = await adminRest<string>("rpc/zx_workspace_snapshot", options);
      const archive = seal(raw, key);
      if (unseal(archive, key) !== raw) throw Error();
      return json(archive);
    }
    if (job === "verify") {
      if (Number(request.headers.get("content-length")) > 710000)
        return new Response(null, { status: 413 });
      const archive = await request.json();
      unseal(archive, key);
      return json({ verified: true, at: archive.at });
    }
    return new Response(null, { status: 404 });
  } catch {
    console.error(JSON.stringify({ event: "ops.failed" }));
    return new Response(null, { status: 503 });
  }
}
