// @vitest-environment node
import { it, vi, expect } from "vitest";
import { gzipSync } from "node:zlib";
import { GET } from "@/app/api/markets/catalogue/route";
it("browses all pages and resolves the exact stock key from a name search", async () => {
  const rows = Array.from({ length: 46 }, (_, i) => ({
    instrument_key: "NSE_EQ|" + i,
    segment: "NSE_EQ",
    trading_symbol: "XYZ" + i,
    name: "Tata Ltd",
    instrument_type: i === 9 ? "EQ" : "NE",
  }));
  vi.stubGlobal(
    "fetch",
    async () => new Response(new Uint8Array(gzipSync(JSON.stringify(rows)))),
  );
  try {
    const first = await GET(new Request("http://localhost/?q=tata"));
    expect(first.headers.get("X-Total")).toBe("46");
    const page = (await first.json()).data;
    expect(page).toHaveLength(40);
    expect(page[0].symbol).toBe("XYZ9");
    expect(
      (await (await GET(new Request("http://localhost/?page=1"))).json()).data,
    ).toHaveLength(6);
    const exact = await GET(
      new Request("http://localhost/?instrument=upstox:NSE_EQ%7C36"),
    );
    expect((await exact.json()).data[0].symbol).toBe("XYZ36");
  } finally {
    vi.unstubAllGlobals();
  }
});
