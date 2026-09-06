import { NextRequest } from "next/server";
import { loadMarketCandles } from "@/lib/market-data/candle-service";
import { fail,ok } from "@/lib/security/api-response";
import type { Timeframe } from "@/types/market";
const timeframes=new Set<Timeframe>(["1m","3m","5m","15m","30m","1h","4h","1d","1w"]);
function id(provider:string,symbol:string){const p=provider.toLowerCase();if(p.includes("forex")||p.includes("mt5"))return`forex:${symbol}`;if(p.includes("future"))return`coindcx-futures:${symbol}`;if(p.includes("coin")||p.includes("crypto"))return`coindcx:${symbol}`;return symbol.toLowerCase().startsWith("upstox:")?symbol:`upstox:${symbol}`}
export async function GET(request:NextRequest){const p=request.nextUrl.searchParams,provider=p.get("provider")??"",symbol=p.get("symbol")??"",tfRaw=p.get("timeframe")??"15m";if(!provider||!symbol)return fail("VALIDATION_ERROR","provider and symbol are required",400);const tf=(timeframes.has(tfRaw as Timeframe)?tfRaw:"15m") as Timeframe;const result=await loadMarketCandles(id(provider,symbol),tf,1200,"user");return result.candles.length?ok(result):fail("CANDLES_EMPTY",result.warning??"No candles available",404,result)}
