import { dependencies, aggregateHealth } from "@/lib/observability/health";
export async function GET() {
  const health = aggregateHealth(await dependencies());
  return Response.json(
    {
      ...health,
      scope: "api-and-scanner",
      release: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12),
    },
    {
      status: health.status === "unavailable" ? 503 : 200,
      headers: { "cache-control": "no-store" },
    },
  );
}
