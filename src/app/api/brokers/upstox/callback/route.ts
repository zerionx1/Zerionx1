import { accessExpiry } from "@/lib/brokers/native-link";
import { NextResponse } from "next/server";

import { callbackUrl, upstoxCode } from "@/lib/brokers/oauth-config";
import { sealBrokerSecret } from "@/lib/brokers/token-vault";
import { adminRest } from "@/lib/supabase/admin-rest";

type Row = Record<string, unknown>;

function redirect(request: Request, query: string) {
  return NextResponse.redirect(
    new URL(`/dashboard/brokers?${query}`, new URL(request.url).origin),
  );
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  if (!state || !/^[a-f0-9-]{36}$/i.test(state)) {
    return redirect(request, "error=upstox_oauth_state");
  }

  const rows = await adminRest<Row[]>(
    `broker_connections?broker_key=eq.upstox&metadata->>oauth_state=eq.${encodeURIComponent(state)}&limit=1`,
    { method: "GET" },
  );

  const connection = rows[0];
  if (!connection) {
    return redirect(request, "error=upstox_oauth_state");
  }

  const meta = connection.metadata as Row;
  const finish = (query: string) =>
    meta.native_return === true
      ? new NextResponse(null, {
          status: 303,
          headers: {
            location: "com.zerionx1.terminal://brokers?" + query,
            "cache-control": "no-store",
            "referrer-policy": "no-referrer",
          },
        })
      : redirect(request, query);
  const elapsed = Date.now() - Date.parse(String(meta.oauth_started_at));

  const filter = `broker_connections?id=eq.${encodeURIComponent(String(connection.id))}&metadata->>oauth_state=eq.${encodeURIComponent(state)}`;
  // Retain only a bounded history of outcomes. No login codes, state or account details.
  const history = (result: string, http?: number) => [
    {
      source: meta.native_return === true ? "android" : "web",
      at: new Date().toISOString(),
      result,
      http,
    },
    ...(Array.isArray(meta.oauth_results)
      ? meta.oauth_results.slice(0, 7)
      : []),
  ];
  const abortLink = async (error: string, http?: number) => {
    const keep = connection.status === "connected";
    const previous = keep ? { ...meta } : {};
    for (const field of [
      "oauth_state",
      "oauth_started_at",
      "oauth_claimed_at",
      "native_return",
    ])
      delete previous[field];
    await adminRest(
      error === "upstox_oauth_state"
        ? filter + "&metadata->>oauth_claimed_at=is.null"
        : filter,
      {
        method: "PATCH",
        body: JSON.stringify({
          status: keep ? "connected" : "degraded",
          metadata: {
            ...previous,
            provider: "upstox",
            oauth_error: error,
            oauth_results: history(error, http),
          },
          updated_at: new Date().toISOString(),
        }),
      },
    ).catch(() => undefined);
    return finish(
      "error=" +
        (error === "UDAPI100058"
          ? "upstox_segments"
          : error === "token_exchange_failed"
            ? "upstox_token"
            : error),
    );
  };
  if (!code || !(elapsed >= 0 && elapsed <= 600000))
    return abortLink("upstox_oauth_state");
  const clientId = process.env.UPSTOX_CLIENT_ID?.trim();
  const clientSecret = process.env.UPSTOX_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) {
    return finish("error=upstox_not_configured");
  }

  // Claim a single-use code before exchange so a duplicate redirect cannot overwrite success.
  const claim = await adminRest<Row[]>(
    filter + "&metadata->>oauth_claimed_at=is.null",
    {
      method: "PATCH",
      body: JSON.stringify({
        metadata: { ...meta, oauth_claimed_at: new Date().toISOString() },
      }),
    },
  );
  if (!claim?.length) return finish("error=upstox_oauth_state");
  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: callbackUrl(request, "upstox"),
    grant_type: "authorization_code",
  });

  const tokenResponse = await fetch(
    "https://api.upstox.com/v2/login/authorization/token",
    {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/x-www-form-urlencoded",
      },
      redirect: "error",
      body,
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    },
  ).catch(() => null);
  if (!tokenResponse) return abortLink("upstox_token");

  const tokenPayload = (await tokenResponse.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;

  if (!tokenResponse.ok || !tokenPayload?.access_token) {
    return abortLink(
      upstoxCode(tokenPayload) ?? "token_exchange_failed",
      tokenResponse.status,
    );
  }

  const receipt = meta.native_return === true ? crypto.randomUUID() : null;
  const saved = await adminRest<Row[]>(filter, {
    method: "PATCH",
    body: JSON.stringify({
      status: "connected",
      metadata: {
        provider: "upstox",
        account_name: String(tokenPayload.user_name ?? "").slice(0, 96),
        masked_id: tokenPayload.user_id
          ? "••••" + String(tokenPayload.user_id).slice(-3)
          : "",
        ...(receipt ? { return_receipt: receipt } : {}),
        oauth_results: history("connected", tokenResponse.status),
        token_envelope: sealBrokerSecret(tokenPayload),
        token_expires_at: accessExpiry(tokenPayload.access_token),
        connected_at: new Date().toISOString(),
      },
      updated_at: new Date().toISOString(),
    }),
  });

  const response =
    saved.length && receipt
      ? NextResponse.redirect(
          new URL("/dashboard/brokers/return", callbackUrl(request, "upstox")),
          303,
        )
      : finish(saved.length ? "connected=upstox" : "error=upstox_oauth_state");
  if (saved.length && receipt) {
    response.cookies.set("zx_upstox_saved", receipt, {
      path: "/dashboard/brokers/return",
      secure: true,
      httpOnly: true,
      sameSite: "lax",
      maxAge: 120,
    });
  }
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.cookies.delete("zx_broker_oauth");
  return response;
}
