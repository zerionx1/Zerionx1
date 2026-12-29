import {
  checkDialog,
  callbackUrl,
  brokerConfigured,
} from "@/lib/brokers/oauth-config";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const clientId = process.env.UPSTOX_CLIENT_ID?.trim() ?? "";
  const redirectUri = callbackUrl(request, "upstox");

  return NextResponse.json({
    configured: brokerConfigured("upstox"),
    dialog:
      clientId && process.env.UPSTOX_REDIRECT_URI
        ? await checkDialog(request)
        : null,
    clientIdFingerprint: clientId
      ? createHash("sha256").update(clientId).digest("hex").slice(0, 16)
      : null,
    redirectUri,
  });
}
