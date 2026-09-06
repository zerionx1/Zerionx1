import { loadMarketCandles } from "@/lib/market-data/candle-service";
import { fail,ok } from "@/lib/security/api-response";
import type { Timeframe } from "@/types/market";
const supported=new Set<Timeframe>(["1m","3m","5m","15m","30m","1h","4h","1d","1w"]);
export async function GET(request:Request,{params}:{params:Promise<{instrumentId:string}>}){const{instrumentId}=await params,raw=new URL(request.url).searchParams.get("timeframe")??"15m",tf=(supported.has(raw as Timeframe)?raw:"15m") as Timeframe;try{const result=await loadMarketCandles(decodeURIComponent(instrumentId),tf,1200,"user");if(!result.candles.length)return fail("CANDLES_EMPTY",result.warning??"No candles available",404,{provider:result.provider,cached:result.cached});return ok(result)}catch(e){return fail("CANDLE_PROVIDER_ERROR",e instanceof Error?e.message:"Candles unavailable",502)}}
