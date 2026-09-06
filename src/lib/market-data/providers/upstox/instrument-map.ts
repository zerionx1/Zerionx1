import type { MarketInstrument, MarketKind } from "@/types/market";

export const UPSTOX_CANONICAL_INSTRUMENTS = {
  "NIFTY 50": "NSE_INDEX|Nifty 50",
  BANKNIFTY: "NSE_INDEX|Nifty Bank",
  RELIANCE: "NSE_EQ|INE002A01018",
  TCS: "NSE_EQ|INE467B01029",
  HDFCBANK: "NSE_EQ|INE040A01034",
} as const;

const REVERSE_CANONICAL = new Map<string, keyof typeof UPSTOX_CANONICAL_INSTRUMENTS>(
  Object.entries(UPSTOX_CANONICAL_INSTRUMENTS).map(([symbol, key]) => [key.toUpperCase(), symbol as keyof typeof UPSTOX_CANONICAL_INSTRUMENTS]),
);

const ALIASES: Record<string, keyof typeof UPSTOX_CANONICAL_INSTRUMENTS> = {
  NIFTY: "NIFTY 50",
  NIFTY50: "NIFTY 50",
  "NIFTY 50": "NIFTY 50",
  BANKNIFTY: "BANKNIFTY",
  "BANK NIFTY": "BANKNIFTY",
  "NIFTY BANK": "BANKNIFTY",
  RELIANCE: "RELIANCE",
  TCS: "TCS",
  HDFCBANK: "HDFCBANK",
  "HDFC BANK": "HDFCBANK",
};

export type UpstoxInstrumentRow = {
  name?: string;
  short_name?: string;
  trading_symbol?: string;
  instrument_key?: string;
  exchange?: string;
  segment?: string;
  instrument_type?: string;
  lot_size?: number;
  tick_size?: number;
  expiry?: string;
  strike_price?: number;
};

export function normalizeIndianLookup(value: string) {
  return value
    .trim()
    .replace(/^upstox:/i, "")
    .replace(/^(?:nse|nfo):/i, "")
    .toUpperCase();
}

export function zerionSymbolForCanonicalKey(key: string) {
  return REVERSE_CANONICAL.get(key.trim().toUpperCase()) ?? key;
}

export function canonicalUpstoxKey(value: string) {
  const raw = value.trim().replace(/^upstox:/i, "");
  if (raw.includes("|")) return raw;
  const alias = ALIASES[normalizeIndianLookup(value)];
  return alias ? UPSTOX_CANONICAL_INSTRUMENTS[alias] : undefined;
}

export function canonicalSearchQueries(value: string) {
  const raw = value.trim().replace(/^upstox:/i, "");
  const byKey = REVERSE_CANONICAL.get(raw.toUpperCase());
  if (byKey) return byKey === "NIFTY 50" ? ["NIFTY 50", "NIFTY"] : byKey === "BANKNIFTY" ? ["NIFTY BANK", "BANKNIFTY"] : [byKey];
  const normalized = normalizeIndianLookup(value);
  if (["NIFTY", "NIFTY50", "NIFTY 50"].includes(normalized)) return ["NIFTY 50", "NIFTY"];
  if (["BANKNIFTY", "BANK NIFTY", "NIFTY BANK"].includes(normalized)) return ["NIFTY BANK", "BANKNIFTY"];
  return [value.replace(/^(?:nse|nfo|upstox):/i, "").trim()];
}

export function upstoxMarketKind(row: UpstoxInstrumentRow): MarketKind {
  const segment = String(row.segment ?? "").toUpperCase();
  const type = String(row.instrument_type ?? "").toUpperCase();
  if (segment.includes("INDEX")) return "indian-index";
  if ((segment.includes("FO") || segment.includes("OPT")) && (type === "CE" || type === "PE")) return "indian-options";
  if (segment.includes("FO") || segment.includes("FUT") || type === "FUT") return "indian-futures";
  if (segment.includes("MCX")) return "commodity";
  return "indian-equity";
}

export function mapUpstoxInstrument(row: UpstoxInstrumentRow): MarketInstrument | null {
  const key = String(row.instrument_key ?? "").trim();
  const symbol = String(row.trading_symbol ?? row.short_name ?? row.name ?? "").trim();
  if (!key || !symbol || !key.includes("|")) return null;
  return {
    id: `upstox:${key}`,
    canonicalId: `upstox:${key}`,
    provider: "upstox",
    providerKey: key,
    symbol,
    displayName: String(row.short_name ?? row.name ?? symbol),
    market: upstoxMarketKind(row),
    exchange: String(row.exchange ?? (key.startsWith("NSE_") ? "NSE" : "UPSTOX")),
    segment: String(row.segment ?? ""),
    currency: "INR",
    tickSize: Number(row.tick_size ?? 0.05),
    lotSize: Number(row.lot_size ?? 1),
    enabled: true,
    providerRequired: true,
    providerAvailability: "available",
    realtimeAvailability: "available",
    searchableText: [row.name, row.short_name, row.trading_symbol, row.expiry, row.strike_price, row.instrument_type].filter(Boolean).join(" "),
  };
}

export function isIndianMarket(market: MarketKind | undefined) {
  return Boolean(market && (market.startsWith("indian-") || market === "commodity" || market === "etf"));
}

export function isProviderBackedIndianInstrument(instrument: MarketInstrument | null | undefined) {
  return Boolean(instrument && isIndianMarket(instrument.market) && instrument.id.startsWith("upstox:") && instrument.providerAvailability !== "unavailable");
}
