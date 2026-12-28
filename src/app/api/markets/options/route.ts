import { canonicalUpstoxKey } from "@/lib/market-data/providers/upstox/instrument-map";
import { upstoxClient } from "@/lib/brokers/upstox-client";
import { sanitizedUpstoxError } from "@/lib/brokers/upstox-errors";
import { resolveIndianInstrument } from "@/lib/market-data/providers/upstox/instrument-resolver";
import { fail, ok } from "@/lib/security/api-response";

type Contract = { name?: string; segment?: string; exchange?: string; expiry?: string; instrument_key?: string; trading_symbol?: string; tick_size?: number; lot_size?: number; instrument_type?: "CE" | "PE"; underlying_key?: string; underlying_symbol?: string; strike_price?: number; weekly?: boolean };
type ChainRow = { expiry_date?: string; strike_price?: number; underlying_key?: string; underlying_spot_price?: number; call_options?: { instrument_key?: string; market_data?: Record<string, unknown>; option_greeks?: Record<string, unknown> }; put_options?: { instrument_key?: string; market_data?: Record<string, unknown>; option_greeks?: Record<string, unknown> } };

export async function GET(request: Request) {
  const url = new URL(request.url);
  const requested = url.searchParams.get("underlying") ?? "NIFTY 50";
  const requestedExpiry = url.searchParams.get("expiry") ?? "";
  try {
    const key=canonicalUpstoxKey(requested);
    const resolved = await resolveIndianInstrument(key?.startsWith("NSE_INDEX|")?"upstox:"+key:requested);
    const today=new Date(Date.now()+19800000).toISOString().slice(0,10);
    if (!resolved?.providerKey) return fail("OPTION_UNDERLYING_NOT_FOUND", `No Upstox underlying resolved for ${requested}`, 404, { category: "MAPPING" });
    // A fuzzy match for a different stock must never become an order ticket.
    const clean=(s:string)=>s.toUpperCase().replace(/[^A-Z0-9]/g,"");
    const aliases:Record<string,string[]>={FINNIFTY:["NIFTYFINSERVICE","NIFTYFINANCIALSERVICES"],MIDCPNIFTY:["NIFTYMIDSELECT","NIFTYMIDCAPSELECT"],SENSEX:["BSESENSEX"],BANKEX:["BSEBANKEX"]};
    const expected=[clean(requested),...(aliases[clean(requested)]??[])];
    if(!key&&![resolved.symbol,resolved.displayName,resolved.providerKey.split("|")[1]??""].some(label=>expected.includes(clean(label))))return fail("SYMBOL","Enter the exact underlying symbol.",404);
    const instrumentKey = resolved.providerKey;
    const contractsPayload = await upstoxClient.optionContracts(instrumentKey) as { data?: Contract[] };
    const contracts = (contractsPayload.data ?? [])
      .filter((row) => (!row.underlying_key||row.underlying_key===instrumentKey)&&row.expiry&&row.expiry>=today&&row.instrument_key && row.trading_symbol && (row.instrument_type === "CE" || row.instrument_type === "PE"))
      .map((row) => ({
        id: `upstox:${row.instrument_key}`, instrumentKey: row.instrument_key!, symbol: row.trading_symbol!,
        name: row.name ?? row.underlying_symbol ?? row.trading_symbol!, exchange: row.exchange ?? "NSE", segment: row.segment ?? "NSE_FO",
        expiry: row.expiry ?? "", strike: Number(row.strike_price ?? 0), type: row.instrument_type ?? "",
        lotSize: Number(row.lot_size ?? 0), tickSize: Number(row.tick_size ?? 0.05), weekly: Boolean(row.weekly),
      }));
    const expiries = [...new Set(contracts.map((row) => row.expiry).filter(Boolean))].sort();
    if(requestedExpiry&&!expiries.includes(requestedExpiry))return fail("INVALID_EXPIRY","Select a current expiry for this index.",400);
    const expiry = requestedExpiry || expiries[0] || "";
    let chain: ChainRow[] = [];
    if (expiry) {
      const chainPayload = await upstoxClient.optionChain(instrumentKey, expiry) as { data?: ChainRow[] };
      chain = (chainPayload.data ?? []).filter((row) => (!row.expiry_date||row.expiry_date===expiry)&&(!row.underlying_key||row.underlying_key===instrumentKey)&&Number(row.strike_price)>0 && (row.call_options?.instrument_key || row.put_options?.instrument_key)).sort((a,b)=>Number(a.strike_price)-Number(b.strike_price));
    }
    return ok({
      provider: "upstox", providerAvailability: "available", underlying: instrumentKey, underlyingInstrument: resolved,
      requested, expiry, expiries, contracts:contracts.filter(c=>c.expiry===expiry), chain,
    });
  } catch (error) {
    const detail = sanitizedUpstoxError(error);
    return fail("OPTION_CHAIN_PROVIDER_ERROR", detail.message, detail.status >= 400 && detail.status < 600 ? detail.status : 502, detail);
  }
}
