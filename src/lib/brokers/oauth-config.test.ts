// @vitest-environment node
import { NextRequest } from "next/server";
import { GET as returnPage } from "@/app/dashboard/brokers/return/route";
import { afterEach, expect, test, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { authorizationUrl, checkDialog } from "./oauth-config";
import { GET } from "@/app/api/brokers/upstox/callback/route";
const rest = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/admin-rest", () => ({ adminRest: rest }));
vi.mock("@/lib/brokers/token-vault", () => ({
  sealBrokerSecret: () => "sealed",
}));
const callback = "https://example.com/api/brokers/upstox/callback";
const state = "12345678-1234-4567-8123-123456789abc";
const req = new Request(callback + "?code=example&state=" + state);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rest.mockReset();
});
test("check registration once, discard provider error detail and do not use the user's state", async () => {
  vi.stubEnv("UPSTOX_CLIENT_ID", " client1\n");
  vi.stubEnv("UPSTOX_REDIRECT_URI", callback + "\n");
  const f = vi.fn(async (_url: URL) =>
    Response.json(
      { errors: [{ error_code: "UDAPI100016", message: "sensitive" }] },
      { status: 401 },
    ),
  );
  vi.stubGlobal("fetch", f);
  expect(await checkDialog(req)).toEqual({
    status: "rejected",
    code: "UDAPI100016",
  });
  await checkDialog(req);
  expect(f).toHaveBeenCalledTimes(1);
  const u = f.mock.calls[0]![0];
  expect(u.searchParams.get("state")).not.toBe(state);
  expect(u.searchParams.get("client_id")).toBe("client1");
  expect(u.searchParams.get("redirect_uri")).toBe(callback);
});
test("do not follow redirects to untrusted hosts", async () => {
  vi.stubEnv("UPSTOX_CLIENT_ID", "client2");
  const f = vi.fn(async () => Response.redirect("https://example.org/"));
  vi.stubGlobal("fetch", f);
  expect(await checkDialog(req)).toEqual({ status: "unknown" });
  expect(f).toHaveBeenCalledTimes(1);
});
test("one exchange, matching callback, native return, duplicate cannot overwrite", async () => {
  vi.stubEnv("UPSTOX_CLIENT_ID", " client3 ");
  vi.stubEnv("UPSTOX_CLIENT_SECRET", " secret\n");
  vi.stubEnv("UPSTOX_REDIRECT_URI", callback + " ");
  const row = {
    id: "test",
    status: "authorizing",
    metadata: {
      oauth_started_at: new Date().toISOString(),
      native_return: true,
    },
  };
  rest
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([]);
  const f = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ access_token: "test" }),
  );
  vi.stubGlobal("fetch", f);
  const result = await GET(req);
  const landing = "https://example.com/dashboard/brokers/return";
  expect(result.headers.get("location")).toBe(landing);
  const receipt = JSON.parse(rest.mock.calls[2]![1].body).metadata
    .return_receipt;
  expect(result.cookies.get("zx_upstox_saved")?.value).toBe(receipt);
  expect(result.cookies.get("zx_upstox_saved")?.httpOnly).toBe(true);
  await GET(req);
  expect(f).toHaveBeenCalledTimes(1);
  const fields = f.mock.calls[0]![1].body as URLSearchParams;
  expect(fields.get("client_secret")).toBe("secret");
  const start = new URL(authorizationUrl(req, "upstox", state));
  for (const k of ["redirect_uri", "client_id"])
    expect(fields.get(k)).toBe(start.searchParams.get(k));
  expect(rest.mock.calls[1]![0]).toContain("oauth_claimed_at=is.null");
});

test("inactive segments return actionable native status without provider details", async () => {
  vi.stubEnv("UPSTOX_CLIENT_ID", "client4");
  vi.stubEnv("UPSTOX_CLIENT_SECRET", "secret");
  const row = {
    id: "test",
    status: "authorizing",
    metadata: {
      oauth_started_at: new Date().toISOString(),
      native_return: true,
    },
  };
  rest
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([row]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json(
        { errors: [{ errorCode: "UDAPI100058", message: "private" }] },
        { status: 403 },
      ),
    ),
  );
  expect((await GET(req)).headers.get("location")).toBe(
    "com.zerionx1.terminal://brokers?error=upstox_segments",
  );
  const patch = JSON.parse(rest.mock.calls[2]![1].body);
  expect(patch.status).toBe("degraded");
  expect(patch.metadata.oauth_error).toBe("UDAPI100058");
  expect(JSON.stringify(patch)).not.toContain("private");
});
test("token rejection survives native redirect and broker refresh without raw error data", async () => {
  const { upstoxIssue } = await import("./oauth-config");
  vi.stubEnv("UPSTOX_CLIENT_ID", "client5");
  vi.stubEnv("UPSTOX_CLIENT_SECRET", "secret");
  const row = {
    id: "test",
    status: "authorizing",
    metadata: {
      oauth_started_at: new Date().toISOString(),
      native_return: true,
    },
  };
  rest
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([row]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json(
        { errors: [{ error_code: "UDAPI100016", message: "private" }] },
        { status: 401 },
      ),
    ),
  );
  expect((await GET(req)).headers.get("location")).toBe(
    "com.zerionx1.terminal://brokers?error=UDAPI100016",
  );
  expect(
    upstoxIssue(JSON.parse(rest.mock.calls[2]![1].body).metadata.oauth_error),
  ).toBe("UDAPI100016");
  expect(upstoxIssue("UDAPI100016&connected=upstox")).toBeNull();
  expect(upstoxIssue("UDAPI100058")).toBe("segments_inactive");
});

test("only verified saved receipts open the connected app screen", async () => {
  const req = new NextRequest(
    "https://example.com/dashboard/brokers/return?connected=upstox",
  );
  expect(await (await returnPage(req)).text()).not.toContain(
    "connected=upstox",
  );
  expect(rest).not.toHaveBeenCalled();
  req.cookies.set("zx_upstox_saved", state);
  rest
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ status: "connected" }]);
  expect(await (await returnPage(req)).text()).not.toContain(
    "location.replace",
  );
  const html = await (await returnPage(req)).text();
  expect(html).toContain("com.zerionx1.terminal://brokers?connected=upstox");
  expect(html).not.toContain(state);
  expect(rest.mock.calls[1]![0]).toContain("return_receipt=eq." + state);
});
test("web and Android start with identical callback and web remains on its original dashboard", async () => {
  vi.stubEnv("UPSTOX_CLIENT_ID", "web");
  vi.stubEnv("UPSTOX_CLIENT_SECRET", "secret");
  vi.stubEnv("UPSTOX_REDIRECT_URI", callback);
  const row = {
    id: "test",
    status: "authorizing",
    metadata: {
      oauth_started_at: new Date().toISOString(),
      native_return: false,
    },
  };
  rest
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([row]);
  const f = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ access_token: "valid" }),
  );
  vi.stubGlobal("fetch", f);
  const result = await GET(req);
  expect(result.headers.get("location")).toBe(
    "https://example.com/dashboard/brokers?connected=upstox",
  );
  expect(result.cookies.has("zx_upstox_saved")).toBe(false);
  expect(
    (f.mock.calls[0]![1].body as URLSearchParams).get("redirect_uri"),
  ).toBe(callback);
});

test("provider rejection preserves the existing account and redacts the new attempt", async () => {
  vi.stubEnv("UPSTOX_CLIENT_ID", "example");
  vi.stubEnv("UPSTOX_CLIENT_SECRET", "secret");
  const row = {
    id: "test",
    status: "connected",
    metadata: {
      token_envelope: "old",
      oauth_state: state,
      oauth_started_at: new Date().toISOString(),
      native_return: true,
      oauth_results: [{ source: "web", result: "connected" }],
    },
  };
  rest
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([row])
    .mockResolvedValueOnce([row]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json(
        { errors: [{ errorCode: "UDAPI100016", message: "private" }] },
        { status: 401 },
      ),
    ),
  );
  await GET(req);
  const saved = JSON.parse(rest.mock.calls[2]![1].body);
  expect(saved.status).toBe("connected");
  expect(saved.metadata.token_envelope).toBe("old");
  expect(saved.metadata.oauth_results).toMatchObject([
    { source: "android", result: "UDAPI100016", http: 401 },
    { source: "web", result: "connected" },
  ]);
  expect(JSON.stringify(saved)).not.toContain(state);
  expect(JSON.stringify(saved)).not.toContain("private");
});

test("legacy callback cannot mark a connection successful just from a code", async () => {
  const { GET: legacy } = await import("@/app/api/brokers/callback/route");
  expect((await legacy(req)).headers.get("location")).toBe(
    "https://example.com/dashboard/brokers?error=oauth",
  );
  expect(rest).not.toHaveBeenCalled();
});
