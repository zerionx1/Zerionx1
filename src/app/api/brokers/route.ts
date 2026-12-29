import {linkStatus} from "@/lib/brokers/native-link";
import { brokerCatalog } from "@/config/brokers";
import {
  authorizationUrl,checkDialog,
  brokerConfigured,
  type OAuthBrokerKey,
} from "@/lib/brokers/oauth-config";
import {
  type CoinDcxCredentials,
  verifyCoinDcxCredentials,
} from "@/lib/brokers/coindcx-core";
import { openBrokerSecret,sealBrokerSecret } from "@/lib/brokers/token-vault";
import { mt5BridgeConfigured } from "@/lib/brokers/mt5-bridge-client";
import { stageMt5Connection, verifyStagedMt5Connection } from "@/lib/brokers/mt5-connection-service";
import { normalizeCoinDcxUserCredentials } from "@/lib/brokers/coindcx-user-credentials";
import { fail, ok } from "@/lib/security/api-response";
import {
  currentUser,
  insert,
  remove,
  select,
  update,
} from "@/lib/supabase/rest";

function isOAuthBroker(key: string): key is OAuthBrokerKey {
  return key === "upstox";
}

function configured(key: string) {
  if (key === "coindcx") {
    return Boolean(process.env.BROKER_TOKEN_ENCRYPTION_KEY);
  }
  if (key === "exness-mt5") {
    return mt5BridgeConfigured();
  }
  return isOAuthBroker(key) ? brokerConfigured(key) : false;
}

export async function GET() {
  const user = await currentUser();
  const connections = await select(
    "broker_connections",
    `owner_id=eq.${user.id}&order=updated_at.desc`,
  );

  const safeConnections = connections.map((row) => {
    const metadata = row.metadata as Record<string, unknown> | undefined;
    let accountName=typeof metadata?.account_name==="string"?metadata.account_name:null;
    let maskedId=typeof metadata?.masked_id==="string"?metadata.masked_id:null;
    // Accounts linked before the native return flow have identity only in the sealed OAuth response.
    if(row.broker_key==="upstox"&&row.status==="connected"&&!accountName&&typeof metadata?.token_envelope==="string"){
      try{
        const identity=openBrokerSecret<Record<string,unknown>>(metadata.token_envelope);
        if(typeof identity.user_name==="string")accountName=identity.user_name.slice(0,96);
        if(identity.user_id)maskedId="••••"+String(identity.user_id).slice(-3);
      }catch{ /* Leave identity empty if the saved envelope is unreadable. */ }
    }
    return {
      connectionIssue:row.broker_key==="upstox"&&row.status==="degraded"&&metadata?.oauth_error==="UDAPI100058"?"segments_inactive":null,
      accountName,maskedId,id:row.id,broker_key:row.broker_key,status:row.broker_key==="upstox"?linkStatus(row.status,metadata):row.status,display_name:row.display_name,updated_at:row.updated_at,
      metadata: metadata
        ? {
            provider: metadata.provider,
            verified_at: metadata.verified_at,
            account_info_present: metadata.account_info_present,
            auth_mode: metadata.auth_mode,
          }
        : undefined,
    };
  });

  const catalog = brokerCatalog.map((broker) => ({
    ...broker,
    configured:
      broker.availability !== "coming-soon"
        ? configured(broker.key)
        : false,
  }));

  return ok({ catalog, connections: safeConnections });
}

async function connectCoinDcx(
  userId: string,
  credentials: CoinDcxCredentials,
) {
  if (!process.env.BROKER_TOKEN_ENCRYPTION_KEY) {
    return fail(
      "BROKER_NOT_CONFIGURED",
      "BROKER_TOKEN_ENCRYPTION_KEY is not configured on the deployed server.",
      503,
    );
  }

  const { apiKey, apiSecret } =
    normalizeCoinDcxUserCredentials(
      credentials.apiKey,
      credentials.apiSecret,
    );

  const info = await verifyCoinDcxCredentials({ apiKey, apiSecret });
  if(!info||typeof info!=="object"||(Array.isArray(info)?!info.length:!Object.keys(info).length))return fail("EMPTY_RESPONSE","No CoinDCX profile received.",503);
  const existing = (
    await select(
      "broker_connections",
      `owner_id=eq.${userId}&broker_key=eq.coindcx&order=updated_at.desc&limit=1`,
    )
  )[0];

  const profile=(Array.isArray(info)?info[0]:info) as Record<string,unknown>|undefined;
  const metadata = {
    account_name:[profile?.first_name,profile?.last_name].filter(n=>typeof n==="string").join(" ").slice(0,96),
    masked_id:profile?.coindcx_id?"••••"+String(profile.coindcx_id).slice(-3):"",
    provider: "coindcx",
    auth_mode: "user-api-credentials",
    token_envelope: sealBrokerSecret({
      api_key: apiKey,
      api_secret: apiSecret,
    }),
    verified_at: new Date().toISOString(),
    account_info_present: true,
  };

  if (existing) {
    await update(
      "broker_connections",
      `id=eq.${String(existing.id)}&owner_id=eq.${userId}`,
      {
        status: "connected",
        metadata,
        updated_at: new Date().toISOString(),
      },
    );
  } else {
    await insert("broker_connections", {
      owner_id: userId,
      broker_key: "coindcx",
      display_name: "CoinDCX",
      status: "connected",
      metadata,
    });
  }

  return ok({
    connected: true,
    brokerKey: "coindcx",
    authMode: "user-api-credentials",
  });
}

export async function POST(request: Request) {
  const user = await currentUser();
  const body = (await request.json().catch(() => null)) as
    | {
        brokerKey?: string;
        nativeReturn?:boolean;
        reuseSaved?:boolean;
        apiKey?: string;
        apiSecret?: string;
        mt5Login?: string;
        mt5Password?: string;
        mt5Server?: string;
        mt5Environment?: "demo" | "real";
      }
    | null;

  const broker = brokerCatalog.find(
    (item) => item.key === body?.brokerKey,
  );

  if (!broker) {
    return fail("VALIDATION_ERROR", "Unsupported broker", 400);
  }

  if (broker.availability === "coming-soon") {
    return fail(
      "BROKER_COMING_SOON",
      `${broker.name} is not enabled for live account connection yet.`,
      409,
    );
  }

  if (broker.key === "coindcx") {
    try {
      if(body?.reuseSaved===true){
        const [row]=await select("broker_connections","owner_id=eq."+user.id+"&broker_key=eq.coindcx&status=in.(degraded,connected)&order=updated_at.desc&limit=1");
        const meta=row?.metadata as Record<string,unknown>|undefined;
        if(!meta?.token_envelope||meta.auth_mode!=="user-api-credentials")return fail("NO_SAVED_KEY","Connect with your CoinDCX API key first.",409);
        const saved=openBrokerSecret<{api_key:string;api_secret:string}>(String(meta.token_envelope));
        return await connectCoinDcx(user.id,{apiKey:saved.api_key,apiSecret:saved.api_secret});
      }
      return await connectCoinDcx(user.id, {
        apiKey: body?.apiKey ?? "",
        apiSecret: body?.apiSecret ?? "",
      });
    } catch (error) {
      const msg=error instanceof Error?error.message:"";
      if(/ip address|whitelist|allowlist/i.test(msg))return fail("IP_RESTRICTED","IP restriction",403);
      if(/fetch failed|timeout|timed out|429|50[0-9]/i.test(msg))return fail("PROVIDER","CoinDCX unreachable",503);
      return fail("BROKER_AUTH_FAILED","Could not verify CoinDCX credentials.",401);
    }
  }

  if (broker.key === "exness-mt5") {
    if (!mt5BridgeConfigured()) {
      return fail("BROKER_NOT_CONFIGURED", "MT5_BRIDGE_URL, MT5_BRIDGE_TOKEN and BROKER_TOKEN_ENCRYPTION_KEY are required.", 503);
    }
    const login = body?.mt5Login?.trim() ?? "";
    const password = body?.mt5Password ?? "";
    const server = body?.mt5Server?.trim() ?? "";
    const environment: "demo" | "real" = body?.mt5Environment === "real" ? "real" : "demo";
    if (!login || !password || !server) return fail("VALIDATION_ERROR", "MT5 login, trading password and server are required.", 400);

    try {
      await stageMt5Connection(user.id, { login, password, server, environment });
      const result = await verifyStagedMt5Connection(user.id);
      if (result.state === "connected") return ok({ connected: true, pending: false, brokerKey: "exness-mt5", authMode: "user-mt5-credentials", environment, verification: result });
      if (result.state === "pending") return ok({ connected: false, pending: true, brokerKey: "exness-mt5", authMode: "user-mt5-credentials", environment, message: result.message, health: result.health }, 202);
      return fail("BROKER_AUTH_FAILED", result.message, 401, result);
    } catch (error) {
      return fail("BROKER_AUTH_FAILED", error instanceof Error ? error.message : "Exness MT5 verification failed.", 401);
    }
  }

  if (!isOAuthBroker(broker.key)) {
    return fail(
      "BROKER_NOT_CONFIGURED",
      `${broker.name} is not enabled in this release.`,
      503,
    );
  }

  if (!brokerConfigured(broker.key)) {
    return fail(
      "BROKER_NOT_CONFIGURED",
      `${broker.name} app credentials are not configured on the server.`,
      503,
    );
  }

  const check=await checkDialog(request);
  if(check.status==="rejected")return fail("BROKER_CONFIG", "Upstox rejected Zerion’s app registration ("+check.code+"). Check the registered API key and callback URL. Your account has not been changed.",503);
  const state = crypto.randomUUID();
  const existing = (
    await select(
      "broker_connections",
      `owner_id=eq.${user.id}&broker_key=eq.${broker.key}&limit=1`,
    )
  )[0];

  const keep=existing?.status==="connected";
  const metadata = {
    ...(keep ? existing.metadata as Record<string,unknown> : {}),
    native_return:body?.nativeReturn===true,
    oauth_claimed_at:null,
    oauth_state: state,
    oauth_started_at: new Date().toISOString(),
    provider: broker.key,
    auth_mode: "oauth",
  };

  if (existing) {
    await update(
      "broker_connections",
      `id=eq.${String(existing.id)}&owner_id=eq.${user.id}`,
      {
        status: keep ? "connected" : "authorizing",
        metadata,
        updated_at: new Date().toISOString(),
      },
    );
  } else {
    await insert("broker_connections", {
      owner_id: user.id,
      broker_key: broker.key,
      display_name: broker.name,
      status: "authorizing",
      metadata,
    });
  }

  const response = ok({
    authorizationUrl: authorizationUrl(
      request,
      broker.key,
      state,
    ),
  });

  response.cookies.set(
    "zx_broker_oauth",
    `${broker.key}:${state}`,
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 10 * 60,
    },
  );

  return response;
}

export async function DELETE(request: Request) {
  const user = await currentUser();
  const id = new URL(request.url).searchParams.get("id");

  if (!id) {
    return fail("VALIDATION_ERROR", "id is required", 400);
  }

  await remove(
    "broker_connections",
    `id=eq.${encodeURIComponent(id)}&owner_id=eq.${user.id}`,
  );

  return ok({ deleted: true });
}
