// Only used for display. Broker response and execution checks remain authoritative.
export function linkStatus(
  status: unknown,
  metadata: Record<string, unknown> | undefined,
  now = Date.now(),
) {
  const started = Date.parse(String(metadata?.oauth_started_at));
  if (status === "authorizing" && !(started <= now && now - started <= 600000))
    return "disconnected";
  const expires = Date.parse(String(metadata?.token_expires_at));
  if (status === "connected" && Number.isFinite(expires) && expires <= now)
    return "expired";
  return status;
}
export function accessExpiry(token: unknown) {
  // This is a UI hint from the response obtained directly from the broker over TLS.
  // A token payload is never used to grant access or to identify a user.
  try {
    if (typeof token !== "string" || token.split(".").length !== 3) return null;
    const { exp } = JSON.parse(
      Buffer.from(token.split(".")[1]!, "base64url").toString("utf8"),
    );
    return Number.isSafeInteger(exp) && exp > 0
      ? new Date(exp * 1000).toISOString()
      : null;
  } catch {
    return null;
  }
}
