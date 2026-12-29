import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { verifiedRelease } from "@/lib/operations/release";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The manifest is bundled with this deployment. Never accept a path from the request.
export async function GET() {
  const release = await verifiedRelease((name) =>
    readFile(join(process.cwd(), "public", "downloads", name)),
  );
  if (!release)
    return new Response("Download unavailable. Please try again later.", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  if (release.rollback)
    console.error(
      JSON.stringify({
        event: "apk.integrity_fallback",
        version: release.filename,
      }),
    );
  return new Response(new Uint8Array(release.apk), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": "attachment; filename=" + release.filename,
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Length": String(release.apk.length),
      "X-Zerion-Release": release.rollback ? "fallback" : "current",
    },
  });
}
