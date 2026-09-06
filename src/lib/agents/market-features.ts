import "server-only";
import { loadMarketCandles } from "@/lib/market-data/candle-service";
import type { Timeframe } from "@/types/market";
import { marketFeatures } from "./market-features-math";
export async function loadMarketFeatures(instrumentId:string,timeframe:Timeframe="5m"){const loaded=await loadMarketCandles(instrumentId,timeframe,240,"scanner");return{...marketFeatures(loaded.candles),timeframe,provider:loaded.provider,cached:loaded.cached,warning:loaded.warning??null}}
