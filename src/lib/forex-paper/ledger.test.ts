import { describe, expect, it } from "vitest";
import { closeFx, createFxLedger, forexPair, markFxLedger, openFx, type FxMark } from "./ledger";
const now=1760000000000;
const id=(n:number)=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0");
const quote=(symbol:string,bid:number,ask:number,eventTime=now)=>({symbol,bid,ask,eventTime,quality:"indicative" as const,executable:false as const});
const mark=(symbol:string,bid:number,ask:number):FxMark=>({pair:quote(symbol,bid,ask),quoteUsd:null,usdInr:quote("USDINR",100,100)});
const marks=(m:FxMark)=>new Map([[m.pair.symbol,m]]);
describe("internal INR Forex paper ledger",()=>{
  it("reserves the last request for an exit",()=>{
    const m=mark("EURUSD",1.1,1.101),l=createFxLedger(1000000);
    l.requests=Object.fromEntries(Array.from({length:4998},(_,i)=>[id(i+10),"used"]));
    const order={requestId:id(1),symbol:"EURUSD",side:"buy" as const,units:1};
    const opened=openFx(l,order,marks(m),now);
    expect(()=>openFx(opened,{...order,requestId:id(2)},marks(m),now)).toThrow(/capacity/);
    expect(closeFx(opened,id(3),id(1),m,now).positions).toHaveLength(0);
  });
  it("uses ask entry and bid exit for longs, never mid-price",()=>{
    const initial=createFxLedger(1000000);
    const opened=openFx(initial,{requestId:id(1),symbol:"EURUSD",side:"buy",units:1000},marks(mark("EURUSD",1.1,1.101)),now);
    expect(markFxLedger(opened,marks(mark("EURUSD",1.1,1.101)),now).equityPaise).toBe(99990000);
    const closed=closeFx(opened,id(2),id(1),mark("EURUSD",1.12,1.121),now);
    expect(closed.balancePaise).toBe(100190000);expect(closed.history[0]?.profitPaise).toBe(190000);
    expect(initial.positions).toHaveLength(0);
  });
  it("uses bid entry and ask exit for shorts",()=>{
    const opened=openFx(createFxLedger(1000000),{requestId:id(1),symbol:"EURUSD",side:"sell",units:1000},marks(mark("EURUSD",1.1,1.101)),now);
    const closed=closeFx(opened,id(2),id(1),mark("EURUSD",1.08,1.081),now);
    expect(closed.history[0]?.profitPaise).toBe(190000);
  });
  it("converts non-USD quote currency using side-aware conversion",()=>{
    const opened=openFx(createFxLedger(1000000),{requestId:id(1),symbol:"EURGBP",side:"buy",units:1000},marks({pair:quote("EURGBP",.85,.851),quoteUsd:quote("GBPUSD",1.25,1.251),usdInr:quote("USDINR",100,100)}),now);
    const closed=closeFx(opened,id(2),id(1),{pair:quote("EURGBP",.86,.861),quoteUsd:quote("GBPUSD",1.25,1.251),usdInr:quote("USDINR",100,100)},now);
    expect(closed.history[0]?.profitPaise).toBe(112500);
  });
  it("converts inverted USDJPY without inventing a USD rate",()=>{
    const opened=openFx(createFxLedger(1000000),{requestId:id(1),symbol:"USDJPY",side:"buy",units:1000},marks(mark("USDJPY",150,150.1)),now);
    expect(opened.positions[0]?.marginPaise).toBe(10006667);
    const closed=closeFx(opened,id(2),id(1),mark("USDJPY",151,151.1),now);
    expect(closed.history[0]?.profitPaise).toBe(59563);
  });
  it("rejects missing conversion, stale quotes, excessive size and non-currency symbols",()=>{
    const l=createFxLedger(1000),order={requestId:id(1),symbol:"EURUSD",side:"buy" as const,units:1000};
    expect(()=>openFx(l,order,marks(mark("EURUSD",1,1.001)),now)).toThrow(/margin/);
    expect(()=>openFx(l,{...order,symbol:"EURGBP",units:1},marks(mark("EURGBP",.8,.81)),now)).toThrow(/conversion/);
    expect(()=>openFx(l,{...order,units:1},marks({pair:quote("EURUSD",1,1.01,now-21000),quoteUsd:null,usdInr:quote("USDINR",100,100)}),now)).toThrow(/Fresh/);
    expect(()=>forexPair("BTCUSD")).toThrow();
    expect(()=>openFx(l,{...order,units:1},marks({...mark("EURUSD",1,1.01),usdInr:null}),now)).toThrow(/INR conversion/);
  });
  it("settles INR quoted pairs without requiring a USD rate",()=>{
    const m={pair:quote("USDINR",90,91),quoteUsd:null,usdInr:null};
    const opened=openFx(createFxLedger(100000),{requestId:id(1),symbol:"USDINR",side:"buy",units:100},marks(m),now);
    expect(opened.currency).toBe("INR");
    expect(opened.positions[0]?.marginPaise).toBe(910000);
    expect(closeFx(opened,id(2),id(1),{pair:quote("USDINR",92,93),quoteUsd:null,usdInr:null},now).history[0]?.profitPaise).toBe(10000);
  });
  it("rejects stale conversion even when the traded pair is fresh",()=>{
    const m={...mark("EURUSD",1,1.01),usdInr:quote("USDINR",100,101,now-21000)};
    expect(()=>openFx(createFxLedger(100000),{requestId:id(1),symbol:"EURUSD",side:"buy",units:100},marks(m),now)).toThrow(/Fresh/);
  });
  it("replays identical actions without duplicate fills and rejects reused IDs",()=>{
    const input={requestId:id(1),symbol:"EURUSD",side:"buy" as const,units:100};
    const m=marks(mark("EURUSD",1,1.01)),l=openFx(createFxLedger(100000),input,m,now);
    expect(openFx(l,input,new Map(),now)).toBe(l);
    expect(()=>openFx(l,{...input,units:101},m,now)).toThrow(/already used/);
    const closed=closeFx(l,id(2),id(1),mark("EURUSD",1.1,1.11),now);
    expect(closeFx(closed,id(2),id(1),mark("EURUSD",1.1,1.11),now)).toBe(closed);
    expect(markFxLedger(l,new Map(),now).equityPaise).toBeNull();
  });
});
