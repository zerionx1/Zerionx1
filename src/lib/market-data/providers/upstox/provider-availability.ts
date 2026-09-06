import type { MarketInstrument } from "@/types/market";

export type ProviderFailure = { code: string; category: string; message: string; status?: number };

export function markIndianStaticUnavailable(instrument: MarketInstrument, error?: ProviderFailure): MarketInstrument {
  const indian = instrument.market.startsWith("indian-") || instrument.market === "commodity" || instrument.market === "etf";
  if (!indian || instrument.id.startsWith("upstox:")) return instrument;
  return {
    ...instrument,
    provider: "upstox",
    providerAvailability: "unavailable",
    realtimeAvailability: "unavailable",
    providerError: error ?? {
      code: "PROVIDER_RESOLUTION_REQUIRED",
      category: "MAPPING",
      message: "Select a provider-backed Upstox instrument before charting",
      status: 409,
    },
  };
}

export function isChartableProviderInstrument(instrument: MarketInstrument | null | undefined) {
  if (!instrument) return false;
  const indian = instrument.market.startsWith("indian-") || instrument.market === "commodity" || instrument.market === "etf";
  if (indian) return instrument.id.startsWith("upstox:") && instrument.providerAvailability !== "unavailable";
  return instrument.id.startsWith("coindcx:") || instrument.id.startsWith("coindcx-futures:") || instrument.market === "forex";
}
