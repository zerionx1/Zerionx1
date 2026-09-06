import "server-only";

import { upstoxClient } from "@/lib/brokers/upstox-client";
import { UpstoxApiError } from "@/lib/brokers/upstox-errors";
import { UPSTOX_SEARCH_MAX_RECORDS } from "@/lib/brokers/upstox-policy";
import type { MarketInstrument, MarketKind } from "@/types/market";
import {
  canonicalSearchQueries,
  canonicalUpstoxKey,
  mapUpstoxInstrument,
  normalizeIndianLookup,
  type UpstoxInstrumentRow,
  zerionSymbolForCanonicalKey,
} from "./instrument-map";

function filtersFor(market?: MarketKind, page = 1, records = UPSTOX_SEARCH_MAX_RECORDS) {
  const params = new URLSearchParams({ page_number: String(page), records: String(Math.min(records, UPSTOX_SEARCH_MAX_RECORDS)) });
  if (market === "indian-equity" || market === "etf") {
    params.set("exchanges", "NSE");
    params.set("segments", "EQ");
  } else if (market === "indian-index") {
    params.set("exchanges", "NSE");
    params.set("segments", "INDEX");
  } else if (market === "indian-futures") {
    params.set("exchanges", "NSE");
    params.set("segments", "FO");
    params.set("instrument_types", "FUT");
  } else if (market === "indian-options") {
    params.set("exchanges", "NSE");
    params.set("segments", "FO");
    params.set("instrument_types", "CE,PE");
  }
  return params.toString();
}

function dedupe(rows: MarketInstrument[]) {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = row.id.toUpperCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function searchUpstoxIndianInstruments(
  query: string,
  market?: MarketKind,
  options: { pages?: number; records?: number } = {},
) {
  const records = Math.min(UPSTOX_SEARCH_MAX_RECORDS, Math.max(1, options.records ?? UPSTOX_SEARCH_MAX_RECORDS));
  const pages = Math.max(1, Math.min(5, options.pages ?? 1));
  const out: MarketInstrument[] = [];
  for (const alias of canonicalSearchQueries(query)) {
    for (let page = 1; page <= pages; page += 1) {
      const payload = (await upstoxClient.instrumentSearch(alias, filtersFor(market, page, records))) as { data?: UpstoxInstrumentRow[] };
      const mapped = (payload.data ?? []).map(mapUpstoxInstrument).filter((row): row is MarketInstrument => Boolean(row));
      out.push(...mapped);
      if (mapped.length < records) break;
    }
  }
  return dedupe(out);
}

export async function resolveIndianInstrument(
  requested: string,
  market?: MarketKind,
): Promise<MarketInstrument | null> {
  const raw = requested.trim();
  const direct = raw.replace(/^upstox:/i, "");
  if (raw.toLowerCase().startsWith("upstox:") && direct.includes("|")) {
    const inferredMarket: MarketKind = direct.startsWith("NSE_INDEX|") ? "indian-index" : direct.startsWith("NSE_FO|") ? "indian-futures" : "indian-equity";
    return {
      id: `upstox:${direct}`, canonicalId: `upstox:${direct}`, provider: "upstox", providerKey: direct,
      symbol: zerionSymbolForCanonicalKey(direct), displayName: zerionSymbolForCanonicalKey(direct), market: market ?? inferredMarket, exchange: "NSE", segment: direct.split("|")[0] ?? "NSE",
      currency: "INR", tickSize: 0.05, lotSize: 1, enabled: true, providerRequired: true,
      providerAvailability: "available", realtimeAvailability: "available",
    };
  }
  const key = canonicalUpstoxKey(raw);
  const wanted = normalizeIndianLookup(raw);

  if (key) {
    const searchTerm = canonicalSearchQueries(key)[0] ?? wanted;
    const validationMarket: MarketKind | undefined = market ?? (key.startsWith("NSE_INDEX|") ? "indian-index" : key.startsWith("NSE_EQ|") ? "indian-equity" : undefined);
    const rows = await searchUpstoxIndianInstruments(searchTerm, validationMarket, { records: 30, pages: 1 });
    const byKey = rows.find((row) => row.providerKey === key);
    if (byKey) return byKey;
    // Canonical keys are maintained Zerion mappings, but the provider still decides availability.
    // If provider search is healthy yet does not return the canonical key, do not fabricate a live row.
    throw new UpstoxApiError(`Upstox did not return canonical instrument ${key}`, 404, "UPSTOX_INSTRUMENT_NOT_FOUND", "MAPPING");
  }

  const rows = await searchUpstoxIndianInstruments(raw, market, { records: 30, pages: 1 });
  if (!rows.length) return null;
  const exact = rows.find((row) => normalizeIndianLookup(row.symbol) === wanted);
  return exact ?? rows[0] ?? null;
}
