import type { MarketQuote } from "@/types/market";
import { isRecentMarketEvent } from "./quote-time";

export function executableQuote(quote:MarketQuote|null|undefined,expectedInstrument?:string):quote is MarketQuote {
 return Boolean(quote && quote.source==="provider" && quote.delayed===false &&
  Number.isFinite(quote.price) && quote.price>0 && isRecentMarketEvent(quote.timestamp,20000) &&
  (!expectedInstrument || quote.instrumentId.trim().toUpperCase()===expectedInstrument.trim().toUpperCase()));
}
