import { NextRequest, NextResponse } from "next/server";
import { adminRest } from "@/lib/supabase/admin-rest";

// Android's session belongs to the app. Chrome receives only a short-lived
// receipt, never a dashboard session, broker token, account ID or OAuth code.
export async function GET(req: NextRequest) {
  const receipt = req.cookies.get("zx_upstox_saved")?.value;
  let saved = false;
  if (
    receipt &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(receipt)
  ) {
    const since = encodeURIComponent(
      new Date(Date.now() - 120000).toISOString(),
    );
    const rows = await adminRest<{ status: string }[]>(
      "broker_connections?select=status&broker_key=eq.upstox&status=eq.connected&metadata->>return_receipt=eq." +
        receipt +
        "&metadata->>connected_at=gte." +
        since +
        "&limit=1",
      { method: "GET" },
    ).catch(() => []);
    saved = rows[0]?.status === "connected";
  }
  const nonce = crypto.randomUUID();
  const target =
    "com.zerionx1.terminal://brokers" + (saved ? "?connected=upstox" : "");
  const response = new NextResponse(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Upstox · Zerion X1</title>
 <style nonce="${nonce}">body{margin:0;display:grid;place-items:center;min-height:100svh;background:linear-gradient(145deg,#fffafa,#efdddf);font:16px/1.5 system-ui;color:#401c28}main{margin:20px;padding:28px;border-radius:24px;background:#fffafaee;box-shadow:0 12px 44px #401c2815;max-width:360px}b{letter-spacing:.16em;font-size:13px;color:#702c40}h1{font-size:25px;line-height:1.25}a{display:block;text-align:center;background:#702c40;border-radius:14px;color:white;text-decoration:none;padding:14px;font-weight:600;margin-top:24px}</style>
 <main><b>ZERION X1</b><h1>${saved ? "Upstox connection saved" : "Check your connection in Zerion"}</h1><p>${saved ? "Opening your Brokers screen. If you stay here, tap below." : "This page can’t confirm the connection. Open Brokers to see the current status."}</p>
 <a href="${target}" id="back">Return to Zerion X1</a></main>
 ${saved ? `<script nonce="${nonce}">location.replace(document.getElementById("back").href)</script>` : ""}</html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
      },
    },
  );
  response.cookies.set("zx_upstox_saved", "", {
    path: "/dashboard/brokers/return",
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: 0,
  });
  return response;
}
