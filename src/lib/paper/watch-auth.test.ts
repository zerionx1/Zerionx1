// @vitest-environment node
import { expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/paper/watch/route";
const { auth, admin } = vi.hoisted(() => ({ auth: vi.fn(), admin: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/rest", () => ({
  AuthenticationRequiredError: class extends Error {},
  currentUser: auth,
}));
vi.mock("@/lib/supabase/admin-rest", () => ({
  adminSelect: admin,
  adminRest: admin,
}));
vi.mock("@/lib/paper/supervisor", () => ({ instruments: ["index"] }));
import { AuthenticationRequiredError } from "@/lib/supabase/rest";
it("returns a typed session error and never touches the ledger for anonymous requests", async () => {
  auth.mockRejectedValue(new AuthenticationRequiredError());
  const res = await GET();
  expect(res.status).toBe(401);
  expect((await res.json()).error.code).toBe("AUTH");
  expect((await POST(new Request("https://example.invalid"))).status).toBe(401);
  expect(admin).not.toHaveBeenCalled();
});
it("rejects live plans and unconfirmed scheduling", async () => {
  auth.mockResolvedValue({ id: "owner", role: "free_user" });
  for (const mode of ["live", "paper"]) {
    const res = await POST(
      new Request("https://example.invalid", {
        method: "POST",
        body: JSON.stringify({ mode, action: "start" }),
      }),
    );
    expect(res.status).toBe(mode === "live" ? 403 : 422);
  }
  expect(admin).not.toHaveBeenCalled();
});
