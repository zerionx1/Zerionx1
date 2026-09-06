export const UPSTOX_SEARCH_MAX_RECORDS = 30;

export function clampUpstoxSearchRecords(value: number | string | null | undefined) {
  const parsed = Number(value ?? 10);
  if (!Number.isFinite(parsed)) return 10;
  return Math.max(1, Math.min(UPSTOX_SEARCH_MAX_RECORDS, Math.trunc(parsed)));
}

export function normalizeUpstoxSearchFilters(filters = "") {
  const params = new URLSearchParams(filters);
  params.set("page_number", String(Math.max(1, Math.trunc(Number(params.get("page_number") ?? 1) || 1))));
  params.set("records", String(clampUpstoxSearchRecords(params.get("records"))));
  return params.toString();
}

export function upstoxMarketCredentialPolicy(env: Record<string, string | undefined>) {
  const analyticsConfigured = Boolean(env.UPSTOX_ANALYTICS_TOKEN?.trim());
  const oauthFallbackAllowed = env.UPSTOX_ALLOW_OAUTH_MARKET_FALLBACK === "true";
  return {
    analyticsConfigured,
    oauthFallbackAllowed,
    preferred: analyticsConfigured ? "analytics" as const : oauthFallbackAllowed ? "oauth-fallback" as const : "missing" as const,
  };
}
