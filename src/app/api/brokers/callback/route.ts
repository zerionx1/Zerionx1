import { NextResponse } from "next/server";

// Legacy links cannot prove a broker connection. Only the provider-specific
// callback may exchange a code and save an authenticated account.
export async function GET(request: Request) {
  return NextResponse.redirect(
    new URL("/dashboard/brokers?error=oauth", request.url),
    {
      status: 303,
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    },
  );
}
