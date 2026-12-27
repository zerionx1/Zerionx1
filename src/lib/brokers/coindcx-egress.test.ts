// @vitest-environment node
import { it, expect, vi, afterEach } from "vitest";
import { coinPrivatePost, verifiedCoinIp } from "./coindcx-egress";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("does not advertise an unverified IP or send a signed request through a partial configuration", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("COINDCX_FIXED_IPV4", "192.0.2.1");
  vi.stubEnv("COINDCX_HTTPS_PROXY", "");
  expect(await verifiedCoinIp()).toBeNull();
  await expect(
    coinPrivatePost("/exchange/v1/users/info", {}, "{}"),
  ).rejects.toThrow("egress unavailable");
  vi.stubEnv("COINDCX_HTTPS_PROXY", "http://invalid.example");
  await expect(
    coinPrivatePost("/exchange/v1/users/info", {}, "{}"),
  ).rejects.toThrow("egress unavailable");
  expect(fetch).not.toHaveBeenCalled();
});
