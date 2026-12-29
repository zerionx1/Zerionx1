import "server-only";

export type OAuthBrokerKey = "upstox";

export function callbackUrl(request: Request, broker: OAuthBrokerKey): string {
  const configured = process.env.UPSTOX_REDIRECT_URI?.trim();
  if (configured) return configured;
  const appUrl = (
    process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin
  ).replace(/\/$/, "");
  return `${appUrl}/api/brokers/${broker}/callback`;
}

export function brokerConfigured(_: OAuthBrokerKey): boolean {
  return Boolean(
    process.env.UPSTOX_CLIENT_ID?.trim() &&
    process.env.UPSTOX_CLIENT_SECRET?.trim() &&
    process.env.BROKER_TOKEN_ENCRYPTION_KEY,
  );
}

export function authorizationUrl(
  request: Request,
  _broker: OAuthBrokerKey,
  state: string,
): string {
  const clientId = process.env.UPSTOX_CLIENT_ID?.trim();
  if (!clientId) throw new Error("UPSTOX_CLIENT_ID is not configured");
  const url = new URL("https://api.upstox.com/v2/login/authorization/dialog");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", callbackUrl(request, "upstox"));
  url.searchParams.set("state", state);
  return url.toString();
}

export function upstoxCode(payload: unknown) {
  const first = (
    payload as { errors?: { errorCode?: string; error_code?: string }[] } | null
  )?.errors?.[0];
  const value = first?.errorCode ?? first?.error_code;
  return typeof value === "string" && /^UDAPI[0-9]{4,7}$/.test(value)
    ? value
    : null;
}

type Check = { status: "login" | "rejected" | "unknown"; code?: string };
let cached: { key: string; until: number; result: Promise<Check> } | undefined;

// No browser cookies, registered state or user token. Stop at the broker login screen.
async function inspectDialog(start: string): Promise<Check> {
  const signal = AbortSignal.timeout(4500);
  try {
    let url = new URL(start);
    for (let i = 0; i < 3; i++) {
      const res = await fetch(url, {
        redirect: "manual",
        cache: "no-store",
        signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) break;
        const next = new URL(location, url);
        if (next.origin === "https://login.upstox.com")
          return { status: "login" };
        if (
          !["https://api-v2.upstox.com", "https://api.upstox.com"].includes(
            next.origin,
          ) ||
          !/^\/(v2\/)?login\/authorization\/dialog$/.test(next.pathname)
        )
          break;
        url = next;
        continue;
      }
      if (res.ok && res.headers.get("content-type")?.includes("text/html"))
        return { status: "login" };
      const code = upstoxCode(await res.json());
      if (code && ["UDAPI100016", "UDAPI100068", "UDAPI100073"].includes(code))
        return { status: "rejected", code };
      break;
    }
  } catch {
    /* Network failures do not prove a configuration error. */
  }
  return { status: "unknown" };
}
export function checkDialog(request: Request) {
  const key = authorizationUrl(request, "upstox", "check");
  if (!cached || cached.key !== key || Date.now() >= cached.until) {
    cached = {
      key,
      until: Date.now() + 60000,
      result: inspectDialog(
        authorizationUrl(request, "upstox", crypto.randomUUID()),
      ),
    };
  }
  return cached.result;
}

export function upstoxIssue(code: unknown) {
  if (code === "UDAPI100058") return "segments_inactive";
  if (
    code === "upstox_token" ||
    code === "token_exchange_failed" ||
    code === "upstox_oauth_state"
  )
    return code;
  return upstoxCode({ errors: [{ errorCode: code }] });
}
