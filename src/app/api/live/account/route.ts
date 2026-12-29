import { UpstoxApiError } from "@/lib/brokers/upstox-errors";
import { ok, fail } from "@/lib/security/api-response";
import { upstoxClient } from "@/lib/brokers/upstox-client";
import { coinDcxAuthRequest, getCoinDcxBalances, verifyCoinDcxCredentials } from "@/lib/brokers/coindcx-core";
import { getConnectedMt5Credentials } from "@/lib/brokers/connection-store";
import { mt5BridgeClient } from "@/lib/brokers/mt5-bridge-client";
import { openBrokerSecret } from "@/lib/brokers/token-vault";
import { currentUser, select } from "@/lib/supabase/rest";
type CoinDcxEnvelope={api_key?:string;api_secret?:string};
async function connectedCoinDcxCredentials(){
 const user=await currentUser(),c=(await select("broker_connections",`owner_id=eq.${user.id}&broker_key=eq.coindcx&status=eq.connected&limit=1`))[0];
 if(!c)throw new Error("CoinDCX account is not connected.");
 const m=c.metadata as Record<string,unknown>|undefined,sealed=String(m?.token_envelope??"");
 if(!sealed)throw new Error("CoinDCX encrypted credentials are missing.");
 const p=openBrokerSecret<CoinDcxEnvelope>(sealed),apiKey=p.api_key?.trim()??"",apiSecret=p.api_secret?.trim()??"";
 if(!apiKey||!apiSecret)throw new Error("CoinDCX encrypted credentials are incomplete.");
 return{apiKey,apiSecret};
}
export async function GET(request:Request){
 const broker=new URL(request.url).searchParams.get("broker");
 try{
  const positionsOnly=new URL(request.url).searchParams.get("view")==="positions"
  if(broker==="upstox"){
   if(positionsOnly)return ok({broker,positions:await upstoxClient.positions()});
   if(new URL(request.url).searchParams.get("view")==="ledger"){const [positions,orders,trades]=await Promise.all([upstoxClient.positions(),upstoxClient.orders(),upstoxClient.trades()]);return ok({broker,positions,orders,trades})}
   const[profile,funds,positions,holdings,orders,trades]=await Promise.all([upstoxClient.profile(),upstoxClient.funds(),upstoxClient.positions(),upstoxClient.holdings(),upstoxClient.orders(),upstoxClient.trades()]);
   return ok({broker:"upstox",profile,funds,positions,holdings,orders,trades});
  }
  if(broker==="coindcx"){
   const credentials=await connectedCoinDcxCredentials();
   if(positionsOnly)return ok({broker,futuresPositions:await coinDcxAuthRequest<Record<string,unknown>[]>(credentials,"/exchange/v1/derivatives/futures/positions",{page:"1",size:"100",margin_currency_short_name:["USDT"]})});
   const[accountInfo,balances,futuresPositions]=await Promise.all([
    verifyCoinDcxCredentials(credentials),getCoinDcxBalances(credentials),
    coinDcxAuthRequest<Record<string,unknown>[]>(credentials,"/exchange/v1/derivatives/futures/positions",{page:"1",size:"100",margin_currency_short_name:["USDT"]}),
   ]);
   return ok({broker:"coindcx",accountInfo,balances,futuresPositions});
  }
  if(broker==="exness-mt5"){
   const credentials=await getConnectedMt5Credentials(),[account,positions]=await Promise.all([mt5BridgeClient.account(credentials),mt5BridgeClient.positions(credentials)]);
   return ok({broker:"exness-mt5",environment:credentials.environment,account,positions});
  }
  return fail("VALIDATION_ERROR","broker must be upstox, coindcx or exness-mt5",400);
 }catch(error){
  if(error instanceof UpstoxApiError&&error.status===401)return fail("BROKER_EXPIRED","Your Upstox session has ended. Reconnect Upstox in Brokers.",409);
  if(error instanceof Error&&/not connected|credentials are incomplete|envelope is missing/.test(error.message))return fail("BROKER_UNLINKED","Connect your account in Brokers.",409)
  return fail("BROKER_SYNC_FAILED","The broker did not return account data. Pull to retry.",502)
 }
}
