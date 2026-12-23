const BASE = "https://biquote.io/api/demo";
type Row = Record<string, unknown>;
export type DemoSide = "buy" | "sell";
export type DemoOrder = { symbol: string; side: DemoSide; volume: number; stopLoss: number; takeProfit: number };
export function demoSymbol(value: string) {
  const symbol = value.trim().toUpperCase().replace(/\//g, "");
  if (!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(symbol)) throw new Error("Invalid demo instrument");
  return symbol;
}
export function demoKey(value: unknown): value is string {
  return typeof value === "string" && /^bqd_[A-Za-z0-9_-]{8,200}$/.test(value);
}
export function demoRecord(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Unexpected demo provider response");
  return value as Row;
}
export function validateDemoOrder(order: DemoOrder, quote: {bid?:number;ask?:number;quality:string}, contract: Row) {
  const {side,volume,stopLoss,takeProfit}=order;
  const bid=quote.bid, ask=quote.ask;
  if (side!=="buy" && side!=="sell") throw new Error("Invalid side");
  if (quote.quality!=="indicative" || typeof bid!=="number" || typeof ask!=="number" || !Number.isFinite(bid) || !Number.isFinite(ask) || bid<=0 || ask<bid) throw new Error("A fresh indicative bid and ask are required");
  const min=Number(contract.minVolume), max=Number(contract.maxVolume), step=Number(contract.volumeStep);
  if (![volume,min,max,step].every(Number.isFinite) || min<=0 || max<min || step<=0 || volume<min-1e-9 || volume>max+1e-9 || Math.abs(volume/step-Math.round(volume/step))>1e-7) throw new Error("Volume does not match the simulator's instrument contract");
  if (![stopLoss,takeProfit].every(v=>Number.isFinite(v)&&v>0) || (side==="buy" ? stopLoss>=bid || takeProfit<=ask : stopLoss<=ask || takeProfit>=bid)) throw new Error("Stop and target must bracket the current bid/ask");
  return order;
}
export class DemoProviderError extends Error {
  constructor(readonly status:number) { super("Demo provider request failed ("+status+")"); }
}
export class BiquoteDemoClient {
  constructor(private readonly fetcher:typeof fetch=fetch) {}
  private async request(path:string, key:string|null, method:"GET"|"POST"="GET", payload?:unknown):Promise<unknown> {
    if(key!==null&&!demoKey(key))throw new Error("Invalid demo account key");
    const response=await this.fetcher(BASE+path,{method,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000),headers:{accept:"application/json",...(key?{"X-Demo-Key":key}:{}),...(payload!==undefined?{"content-type":"application/json"}:{})},...(payload!==undefined?{body:JSON.stringify(payload)}:{})});
    if(!response.ok)throw new DemoProviderError(response.status);
    return response.json();
  }
  async create(balance:number, leverage:number) {
    if(!Number.isFinite(balance)||balance<100||balance>10_000_000||!Number.isInteger(leverage)||leverage<1||leverage>1000)throw new Error("Invalid virtual account settings");
    const r=demoRecord(await this.request("/accounts",null,"POST",{balance,leverage,stopOutLevel:50}));
    if(!demoKey(r.accountKey)||typeof r.accountId!=="string"||!r.accountId)throw new Error("Demo account creation unconfirmed");
    return {accountId:r.accountId, accountKey:r.accountKey};
  }
  async account(key:string){const r=demoRecord(await this.request("/account",key));return r.account?demoRecord(r.account):r;}
  async positions(key:string){return this.rows(await this.request("/positions",key),"positions");}
  async history(key:string){return this.rows(await this.request("/history?limit=30",key),"deals");}
  private rows(raw:unknown, field:string):Row[]{const v=Array.isArray(raw)?raw:demoRecord(raw)[field]??demoRecord(raw).items;if(!Array.isArray(v))throw new Error("Invalid demo list");return v.map(demoRecord);}
  async instrument(symbol:string,key:string){const r=demoRecord(await this.request("/instruments/"+encodeURIComponent(demoSymbol(symbol)),key));return r.instrument?demoRecord(r.instrument):r;}
  async order(key:string,order:DemoOrder,requestId:string){
    if(!/^[0-9a-f-]{36}$/i.test(requestId))throw new Error("Invalid demo order reference");
    return demoRecord(await this.request("/orders",key,"POST",{...order,symbol:demoSymbol(order.symbol),type:"market",comment:"zerion-demo-"+requestId}));
  }
  async close(key:string,id:number){if(!Number.isSafeInteger(id)||id<=0)throw new Error("Invalid demo position");return demoRecord(await this.request("/positions/"+id+"/close",key,"POST",{}));}
}
