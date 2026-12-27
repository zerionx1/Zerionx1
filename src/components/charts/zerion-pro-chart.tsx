"use client";
import {changeScope,names,type Indicator} from "@/lib/charts/indicator-scope";
import {useStudies} from "@/components/mobile/studies";
import {studyPlot} from "@/lib/strategy/chart-rules";

import { useEffect, useMemo, useRef, useState } from "react";
import { chartGeometry, chartPriceRange, chartViewport } from "@/lib/charts/chart-viewport";
import type { Candle } from "@/types/market";
import { TIMEFRAME_MS } from "@/lib/market-data/live-candle-builder";
import type { Timeframe } from "@/types/market";

export type ChartPriceLine = {
  id: string;
  price: number;
  label: string;
  kind: "entry" | "stop" | "target" | "support" | "resistance" | "fib";
  pnl?: number;
  exit?: {
    mode: "paper" | "live";
    positionId: string;
    broker?: "upstox" | "exness-mt5" | "coindcx";
    instrumentToken?: string;
    ticket?: number;
    volume?: number;
    symbol?: string;
    quantity?: number;
    product?: string;
  };
};

type Tool = "cursor" | "trend" | "hline" | "vline" | "ray" | "rect" | "fib" | "text" | "erase";
const toolLabels: Record<Tool, string> = {cursor:"Crosshair / pan",trend:"Trend line",hline:"Horizontal line",vline:"Vertical line",ray:"Ray",rect:"Rectangle",fib:"Fibonacci retracement",text:"Text",erase:"Erase"};
type Anchor = { index: number; price: number; time?: string };
type Drawing = { id: string; tool: Exclude<Tool, "cursor" | "erase">; a: Anchor; b?: Anchor; text?: string };

type Props = {
  snapshot?:boolean;
  candles: Candle[];
  symbol?: string;
  timeframe?: Timeframe;
  height?: number;
  livePrice?: number | null;
  priceLines?: ChartPriceLine[];
  instrumentId?: string;
  onExitPriceLine?: (line: ChartPriceLine) => void;
  exitBusyId?: string;
};

const average = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const fmt = (v: number) =>
  Number.isFinite(v) ? v.toLocaleString(undefined, { maximumFractionDigits: Math.abs(v)>=100?2:Math.abs(v)>=1?5:8 }) : "—";

function sma(c: Candle[], p: number) {
  return c.map((_, i) => (i + 1 < p ? null : average(c.slice(i + 1 - p, i + 1).map((x) => x.close))));
}
function ema(c: Candle[], p: number) {
  if (!c.length) return [] as number[];
  const k = 2 / (p + 1);
  let last = c[0]!.close;
  return c.map((x, i) => (last = i ? x.close * k + last * (1 - k) : x.close));
}
function vwap(c: Candle[]) {
  let pv = 0, vol = 0;
  return c.map((x) => {
    const v = Math.max(0, Number(x.volume ?? 0));
    const t = (x.high + x.low + x.close) / 3;
    pv += t * v; vol += v;
    return vol ? pv / vol : t;
  });
}
function std(v: number[]) {
  const m = average(v);
  return Math.sqrt(average(v.map((x) => (x - m) ** 2)));
}
function bollinger(c: Candle[], p = 20) {
  return c.map((_, i) => {
    if (i + 1 < p) return null;
    const values = c.slice(i + 1 - p, i + 1).map((x) => x.close);
    const m = average(values), s = std(values) * 2;
    return { mid: m, upper: m + s, lower: m - s };
  });
}
function tr(c: Candle[], i: number) {
  const x = c[i]!, prev = c[i - 1];
  return prev
    ? Math.max(x.high - x.low, Math.abs(x.high - prev.close), Math.abs(x.low - prev.close))
    : x.high - x.low;
}
function atr(c: Candle[], p = 14) {
  return c.map((_, i) => (i + 1 < p ? null : average(c.slice(i + 1 - p, i + 1).map((__, j) => tr(c, i + 1 - p + j)))));
}
function rsi(c: Candle[], p = 14) {
  return c.map((_, i) => {
    if (i < p) return null;
    let gains = 0, losses = 0;
    for (let j = i - p + 1; j <= i; j++) {
      const d = c[j]!.close - c[j - 1]!.close;
      if (d >= 0) gains += d; else losses -= d;
    }
    if (!losses) return 100;
    const rs = gains / losses;
    return 100 - 100 / (1 + rs);
  });
}
function macd(c: Candle[],a=12,b=26) {
  const fast = ema(c, a), slow = ema(c, b);
  const line = c.map((_, i) => fast[i]! - slow[i]!);
  const signal: number[] = [];
  const k = 2 / 10;
  let last = line[0] ?? 0;
  line.forEach((x, i) => { last = i ? x * k + last * (1 - k) : x; signal.push(last); });
  return { line, signal, hist: line.map((x, i) => x - signal[i]!) };
}
function supertrend(c: Candle[], p = 10, m = 3) {
  const a = atr(c, p);
  let trend = 1;
  return c.map((x, i) => {
    const av = a[i];
    if (av == null) return null;
    const mid = (x.high + x.low) / 2;
    const upper = mid + m * av, lower = mid - m * av;
    if (x.close > upper) trend = 1;
    if (x.close < lower) trend = -1;
    return trend === 1 ? lower : upper;
  });
}

export function ZerionProChart({
  candles,
  snapshot=false,symbol = "Instrument",
  timeframe = "15m",
  height = 640,
  livePrice = null,
  priceLines = [],
  instrumentId = symbol,
  onExitPriceLine,
  exitBusyId = "",
}: Props) {
  const {items:installed,choices,save,busy,message,ready}=useStudies();
  const items=useMemo(()=>installed.filter(s=>!s.chart||s.chart===instrumentId),[installed,instrumentId]);
  const [all,applyAll]=useState(false);
  const manual=useMemo(()=>new Set(choices.filter(c=>!c.chart||c.chart===instrumentId).map(c=>c.name)),[choices,instrumentId]);
  const marks=useMemo(()=>{
    const end=Date.now();
    const closed=candles.filter(c=>Date.parse(c.time)+TIMEFRAME_MS[timeframe]<=end);
    return items.filter(s=>!s.hidden).map(s=>studyPlot(closed,s));
  },[candles,items,timeframe]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({width:0,height:0});
  const [showAnalysis, setShowAnalysis] = useState(false);
  const pinch = useRef<{distance:number;count:number} | null>(null);
  const [drawingsLoaded, setDrawingsLoaded] = useState(false);
  const [drawingRevision, setDrawingRevision] = useState(0);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; pan: number } | null>(null);
  const [visibleCount, setVisibleCount] = useState(72);
  useEffect(()=>{if(matchMedia("(max-width: 600px), (pointer: coarse) and (orientation: portrait)").matches)setVisibleCount(38)},[]);
  const [pan, setPan] = useState(0);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [tool, setTool] = useState<Tool>("cursor");
  const [pickQuickDraw, setPickQuickDraw] = useState(false);
  const [quickDraw, setQuickDraw] = useState<{ anchor: Anchor; x: number; y: number } | null>(null);
  const [pending, setPending] = useState<Anchor | null>(null);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [history, setHistory] = useState<Drawing[][]>([]);
  const [redo, setRedo] = useState<Drawing[][]>([]);

  const macdRule=items.find(s=>!s.hidden&&s.rule===10);
  const bands=items.find(s=>!s.hidden&&s.rule===2);
  const indicators=useMemo(()=>{
    const result=new Set(manual);
    if(macdRule)result.add("macd");
    if(items.some(s=>!s.hidden&&(s.rule===3||s.rule===7)))result.add("rsi");
    return result;
  },[manual,macdRule,items]);

  const viewport = useMemo(() => chartViewport(candles.length, visibleCount, pan), [candles.length, visibleCount, pan]);
  const visible = useMemo(() => candles.slice(viewport.start, viewport.end), [candles, viewport]);
  const priceExtent=useMemo(()=>{
    const base=chartPriceRange(visible);
    let {lo,hi}=base;
    for(const m of marks)if(!m.oscillator)for(const values of m.lines)for(const v of values.slice(viewport.start,viewport.end)){
      if(v===null||!Number.isFinite(v))continue;
      lo=Math.min(lo,v-base.range*.025);hi=Math.max(hi,v+base.range*.025);
    }
    return {lo,hi,range:hi-lo};
  },[visible,marks,viewport]);
  const lines = useMemo(() => priceLines.filter(line => line.exit || (showAnalysis && line.kind !== "fib") || (!line.id.startsWith("ai-") && (line.kind === "stop" || line.kind === "target"))), [priceLines, showAnalysis]);
  useEffect(() => {
    const stage = stageRef.current; if (!stage) return;
    const update = () => { setSize({width:stage.clientWidth,height:stage.clientHeight}); };
    update(); const observer = new ResizeObserver(update); observer.observe(stage);
    return () => observer.disconnect();
  }, []);
  const autoTrend = useMemo(() => {
    if (visible.length < 8) return null;
    const count = Math.min(48, visible.length);
    const startIndex = visible.length - count;
    const sample = visible.slice(startIndex);
    const xMean = (count - 1) / 2;
    const yMean = sample.reduce((sum, candle) => sum + candle.close, 0) / count;
    let numerator = 0, denominator = 0;
    sample.forEach((candle, index) => { const dx = index - xMean; numerator += dx * (candle.close - yMean); denominator += dx * dx; });
    const slope = denominator ? numerator / denominator : 0;
    const intercept = yMean - slope * xMean;
    return { startIndex, endIndex: visible.length - 1, startPrice: intercept, endPrice: intercept + slope * (count - 1), direction: slope >= 0 ? "UP" : "DOWN" };
  }, [visible]);

  const series = useMemo(() => {
    const slice = <T,>(values:T[])=>values.slice(viewport.start,viewport.end);
    const m=macd(candles,macdRule?.fast,macdRule?.slow);
    return {sma:slice(sma(candles,20)),ema:slice(ema(candles,20)),vwap:slice(vwap(candles)),bb:slice(bollinger(candles,bands?.slow)),atr:slice(atr(candles)),rsi:slice(rsi(candles)),macd:{line:slice(m.line),signal:slice(m.signal),hist:slice(m.hist)},supertrend:slice(supertrend(candles))};
  }, [candles,viewport,macdRule,bands]);

  useEffect(() => {
    const controller = new AbortController();
    setDrawingsLoaded(false); setDrawingRevision(0); setDrawings([]); setHistory([]); setRedo([]); setPending(null);
    void fetch(`/api/chart/drawings?instrument=${encodeURIComponent(instrumentId)}&timeframe=${encodeURIComponent(timeframe)}`, {
      cache: "no-store", signal: controller.signal,
    }).then((r) => r.ok ? r.json() : null).then((body) => {
      if (!controller.signal.aborted && body?.data && Array.isArray(body.data)) { setDrawings(body.data as Drawing[]); setDrawingsLoaded(true); }
    }).catch(() => {});
    return () => controller.abort();
  }, [instrumentId, timeframe]);

  useEffect(() => {
    if (!drawingsLoaded || drawingRevision === 0) return;
    const timer = window.setTimeout(() => {
      void fetch(`/api/chart/drawings?instrument=${encodeURIComponent(instrumentId)}&timeframe=${encodeURIComponent(timeframe)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ drawings }),
      }).catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [drawings, instrumentId, timeframe, drawingsLoaded, drawingRevision]);

  function commit(next: Drawing[]) {
    setHistory((h) => [...h.slice(-30), drawings]);
    setRedo([]);
    setDrawings(next); setDrawingRevision(v=>v+1);
  }

  function undo() {
    const previous = history.at(-1);
    if (!previous) return;
    setRedo((r) => [drawings, ...r].slice(0, 30));
    setDrawings(previous); setDrawingRevision(v=>v+1);
    setHistory((h) => h.slice(0, -1));
  }
  function redoOnce() {
    const next = redo[0];
    if (!next) return;
    setHistory((h) => [...h, drawings]);
    setDrawings(next); setDrawingRevision(v=>v+1);
    setRedo((r) => r.slice(1));
  }

  useEffect(() => {
    const canvas = canvasRef.current, stage = stageRef.current;
    if (!canvas || !stage || !visible.length || !size.width || !size.height) return;
    const dpr = Math.min((window.devicePixelRatio||1)*stage.getBoundingClientRect().width/size.width,3);
    const width = size.width, height = size.height;
    canvas.width = width*dpr; canvas.height=height*dpr; canvas.style.width=`${width}px`; canvas.style.height=`${height}px`;
    const raw=canvas.getContext("2d"); if(!raw)return; const ctx=raw; ctx.scale(dpr,dpr);

    const {right,left,top,plotW,chartH,rsiH,macdH,volumeH,atrH}=chartGeometry(width,height,indicators);
    const {lo,hi,range}=priceExtent;
    const x=(i:number)=>left+((i+.5)/visible.length)*plotW;
    const y=(p:number)=>top+((hi-p)/range)*chartH;

    ctx.fillStyle="#fff";ctx.fillRect(0,0,width,height);ctx.font=width<480?"600 14px system-ui":"600 16px system-ui";ctx.lineWidth=1;
    const ticks=Math.max(2,Math.min(6,Math.floor(chartH/42)));
    for(let i=0;i<=ticks;i++){const yy=top+chartH*i/ticks;ctx.strokeStyle="#e3e7eb";ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(width-right,yy);ctx.stroke();ctx.fillStyle="#263344";if(livePrice==null||Math.abs(y(livePrice)-yy)>23)ctx.fillText(fmt(hi-range*i/ticks),width-right+6,yy+5,right-10)}
    const timeLines=Math.min(7,visible.length,Math.max(2,Math.floor(plotW/155)));
    const timeFormat=new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric",...(timeframe==="1d"||timeframe==="1w"?{}:{hour:"2-digit",minute:"2-digit"})});
    let labelEnd=0;
    for(let i=0;i<timeLines;i++){
      const idx=Math.round(i*(visible.length-1)/Math.max(1,timeLines-1)),xx=x(idx);
      ctx.strokeStyle="#e3e7eb";ctx.beginPath();ctx.moveTo(xx,top);ctx.lineTo(xx,top+chartH);ctx.stroke();
      const label=timeFormat.format(new Date(visible[idx]!.time)),w=ctx.measureText(label).width;
      const begin=Math.max(left,Math.min(width-w-6,xx-w/2));
      if(begin>=labelEnd){ctx.fillStyle="#263344";ctx.fillText(label,begin,height-10);labelEnd=begin+w+12}
    }
    const slot=plotW/visible.length,bodyW=Math.max(1,Math.min(19,slot*.76));
    visible.forEach((c,i)=>{const xx=x(i),color=c.close>=c.open?"#00845b":"#d52d40";ctx.strokeStyle=color;ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(xx,y(c.high));ctx.lineTo(xx,y(c.low));ctx.stroke();const y1=y(c.open),y2=y(c.close);ctx.fillRect(xx-bodyW/2,Math.min(y1,y2),bodyW,Math.max(1.5,Math.abs(y2-y1)))});

    const placed=new Set<string>();
    for(const study of marks)for(const mark of study.points){
      const i=mark.index-viewport.start,bar=visible[i],key=mark.index+mark.side;
      if(!bar||placed.has(key))continue;
      placed.add(key);
      const up=mark.side==="up",xx=x(i),dir=up?1:-1;
      const yy=up?Math.min(y(bar.low)+4,top+chartH-10):Math.max(y(bar.high)-4,top+10);
      ctx.beginPath();ctx.moveTo(xx,yy);ctx.lineTo(xx-5,yy+dir*8);ctx.lineTo(xx+5,yy+dir*8);ctx.closePath();
      ctx.fillStyle=up?"#00845b":"#d52d40";ctx.fill();
    }
    if(showAnalysis&&autoTrend){ctx.setLineDash([7,4]);ctx.strokeStyle=autoTrend.direction==="UP"?"#00845b":"#d52d40";ctx.lineWidth=1.6;ctx.beginPath();ctx.moveTo(x(autoTrend.startIndex),y(autoTrend.startPrice));ctx.lineTo(x(autoTrend.endIndex),y(autoTrend.endPrice));ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=ctx.strokeStyle;ctx.fillText(`Auto trend ${autoTrend.direction}`,x(autoTrend.startIndex)+6,y(autoTrend.startPrice)-8);ctx.lineWidth=1;}

    const line=(values:Array<number|null>,color:string,width=1.25)=>{ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();let started=false;values.forEach((v,i)=>{if(v==null||!Number.isFinite(v)){started=false;return}started?ctx.lineTo(x(i),y(v)):ctx.moveTo(x(i),y(v));started=true});ctx.stroke();ctx.lineWidth=1};
    ctx.save();
    ctx.beginPath();ctx.rect(left,top,width-right-left,chartH);ctx.clip();
    marks.forEach((study)=>{
      if(study.oscillator)return;
      study.lines.forEach((values,j)=>{
        ctx.setLineDash(j===0?[]:j===1?[8,4]:[2,4]);
        line(values.slice(viewport.start,viewport.end),j===1?"#ac5600":"#315bc4",j===0?2.5:1.8);
      });
    });
    ctx.restore();
    if(indicators.has("sma"))line(series.sma,"#263344");
    if(indicators.has("ema"))line(series.ema,"#245bd6");
    if(indicators.has("vwap"))line(series.vwap,"#7848aa");
    if(indicators.has("supertrend"))line(series.supertrend.map((v,i)=>v!=null&&visible[i]!.close>=v?v:null),"#00845b",2);
    if(indicators.has("supertrend"))line(series.supertrend.map((v,i)=>v!=null&&visible[i]!.close<v?v:null),"#d52d40",2);
    if(indicators.has("bb")){line(series.bb.map(v=>v?.upper??null),"#263344");line(series.bb.map(v=>v?.mid??null),"#cc2d43");line(series.bb.map(v=>v?.lower??null),"#263344")}

    if(indicators.has("volume")){
      const vTop=top+chartH+8,vBottom=vTop+48,maxV=Math.max(...visible.map(c=>Number(c.volume??0)),1);
      visible.forEach((c,i)=>{const h=Number(c.volume??0)/maxV*43;ctx.fillStyle=c.close>=c.open?"#00845b":"#d52d40";ctx.fillRect(x(i)-bodyW/2,vBottom-h,bodyW,h)});
      ctx.fillStyle="#263344";ctx.fillText("VOL",left+4,vTop+10);
    }

    let panelTop=top+chartH+12+volumeH;
    if(indicators.has("rsi")){
      const topR=panelTop,bottomR=topR+70,ry=(v:number)=>bottomR-(v/100)*(bottomR-topR);
      const oscillators=marks.filter(m=>m.oscillator);
      const levels=new Set(oscillators.flatMap(m=>m.rule===7?[20,80]:[30,70]));
      if(manual.has("rsi")){levels.add(30);levels.add(70)}
      levels.forEach(v=>{ctx.strokeStyle="#cc2d43";ctx.beginPath();ctx.moveTo(left,ry(v));ctx.lineTo(width-right,ry(v));ctx.stroke();ctx.fillStyle="#263344";ctx.fillText(String(v),width-right+8,ry(v)+4)});
      const traces=oscillators.map(m=>m.lines[0]?.slice(viewport.start,viewport.end)??[]);
      if(manual.has("rsi"))traces.push(series.rsi);
      traces.forEach((trace,n)=>{
        ctx.strokeStyle="#263344";ctx.setLineDash(n%2?[6,3]:[]);ctx.beginPath();let s=false;
        trace.forEach((v,i)=>{if(v==null)return;s?ctx.lineTo(x(i),ry(v)):ctx.moveTo(x(i),ry(v));s=true});if(s)ctx.stroke();
      });
      ctx.setLineDash([]);ctx.fillStyle="#263344";ctx.fillText(oscillators.map(m=>m.rule===7?"%K":"RSI").join(" / ")||"RSI",left+4,topR+10);panelTop+=rsiH;
    }
    if(indicators.has("macd")){
      const topM=panelTop,bottomM=topM+70,maxAbs=Math.max(...series.macd.hist.map(Math.abs),...series.macd.line.map(Math.abs),1e-9),my=(v:number)=>(topM+bottomM)/2-v/maxAbs*(bottomM-topM)/2*.85;
      ctx.strokeStyle="#263344";ctx.beginPath();ctx.moveTo(left,my(0));ctx.lineTo(width-right,my(0));ctx.stroke();
      series.macd.hist.forEach((v,i)=>{ctx.fillStyle=v>=0?"#00845b":"#d52d40";ctx.fillRect(x(i)-bodyW/2,Math.min(my(v),my(0)),bodyW,Math.max(1,Math.abs(my(v)-my(0))))});
      const ml=(vals:number[],color:string)=>{ctx.strokeStyle=color;ctx.beginPath();vals.forEach((v,i)=>i?ctx.lineTo(x(i),my(v)):ctx.moveTo(x(i),my(v)));ctx.stroke()};ml(series.macd.line,"#263344");ml(series.macd.signal,"#cc2d43");ctx.fillStyle="#263344";ctx.fillText("MACD",left+4,topM+10);
    }

    if(livePrice!=null&&livePrice>=lo&&livePrice<=hi){const yy=y(livePrice),tone=livePrice>=visible.at(-1)!.open?"#007950":"#c22038";ctx.setLineDash([5,4]);ctx.strokeStyle=tone;ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(width-right,yy);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle=tone;ctx.fillRect(width-right,yy-13,right,26);ctx.fillStyle="#fff";ctx.fillText(fmt(livePrice),width-right+5,yy+5,right-10)}

    const lineColor:Record<ChartPriceLine["kind"],string>={entry:"#263344",stop:"#cc2d43",target:"#00845b",support:"#00845b",resistance:"#cc2d43",fib:"#263344"};
    const labelRows:number[]=[];
    lines.forEach(pl=>{
      if(pl.price<lo||pl.price>hi)return;
      const yy=y(pl.price);
      ctx.setLineDash(pl.kind==="entry"?[]:[4,4]);
      ctx.strokeStyle=lineColor[pl.kind];
      ctx.lineWidth=pl.kind==="entry"?1.6:1.2;
      ctx.beginPath();
      ctx.moveTo(left,yy);
      ctx.lineTo(width-right,yy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth=1;
      if(pl.exit)return;
      const pnlText=typeof pl.pnl==="number"?` ${pl.pnl>=0?"+":""}${fmt(pl.pnl)}`:"";
      const label=`${pl.label}${pnlText}`;
      ctx.fillStyle=lineColor[pl.kind];
      if(!labelRows.some(row=>Math.abs(row-yy)<14)){ctx.fillText(label,left+8,yy-6);labelRows.push(yy);}

    });

    function ax(a:Anchor){const index=a.time?candles.findIndex(c=>c.time===a.time):a.index;return x(index-viewport.start)} function ay(a:Anchor){return y(a.price)}
    ctx.save();ctx.beginPath();ctx.rect(left,top,plotW,chartH);ctx.clip();
    drawings.forEach(d=>{ctx.strokeStyle="#263344";ctx.fillStyle="#263344";ctx.lineWidth=1.2;const aX=ax(d.a),aY=ay(d.a),b=d.b,bX=b?ax(b):aX,bY=b?ay(b):aY;
      if(d.tool==="hline"){ctx.beginPath();ctx.moveTo(left,aY);ctx.lineTo(width-right,aY);ctx.stroke()}
      else if(d.tool==="vline"){ctx.beginPath();ctx.moveTo(aX,top);ctx.lineTo(aX,top+chartH);ctx.stroke()}
      else if(d.tool==="trend"||d.tool==="ray"){ctx.beginPath();ctx.moveTo(aX,aY);const endX=d.tool==="ray"?width-right:bX;const slope=(bX-aX)?(bY-aY)/(bX-aX):0;ctx.lineTo(endX,d.tool==="ray"?aY+slope*(endX-aX):bY);ctx.stroke()}
      else if(d.tool==="rect"){ctx.strokeRect(Math.min(aX,bX),Math.min(aY,bY),Math.abs(bX-aX),Math.abs(bY-aY))}
      else if(d.tool==="fib"){[0,.236,.382,.5,.618,.786,1].forEach(level=>{const yy=aY+(bY-aY)*level;ctx.beginPath();ctx.moveTo(Math.min(aX,bX),yy);ctx.lineTo(Math.max(aX,bX),yy);ctx.stroke();ctx.fillText(String(level),Math.max(aX,bX)+4,yy+3)})}
      else if(d.tool==="text"){ctx.fillText(d.text??"Note",aX,aY)}
    });

    ctx.restore();
    if(indicators.has("atr")){const aTop=panelTop+macdH,aBottom=aTop+45;const maxAtr=Math.max(...series.atr.map(v=>v??0),1e-9);ctx.strokeStyle="#263344";ctx.beginPath();let started=false;series.atr.forEach((v,i)=>{if(v==null)return;const yy=aBottom-v/maxAtr*40;started?ctx.lineTo(x(i),yy):ctx.moveTo(x(i),yy);started=true});if(started)ctx.stroke();ctx.fillStyle="#263344";ctx.fillText("ATR",left+4,aTop+10);}
    void atrH;
    if(hoverIndex!=null&&visible[hoverIndex]){const xx=x(hoverIndex),yy=y(visible[hoverIndex]!.close);ctx.setLineDash([3,3]);ctx.strokeStyle="#263344";ctx.beginPath();ctx.moveTo(xx,top);ctx.lineTo(xx,top+chartH);ctx.moveTo(left,yy);ctx.lineTo(width-right,yy);ctx.stroke();ctx.setLineDash([])}
  }, [priceExtent,marks,manual,autoTrend,drawings,hoverIndex,indicators,livePrice,lines,series,visible,size,showAnalysis,viewport.start,candles,timeframe]);

  const hovered = hoverIndex != null ? visible[hoverIndex] : visible.at(-1);
  const [clock,setClock]=useState(0);
  useEffect(()=>{const t=setInterval(()=>setClock(Date.now()),1000);return()=>clearInterval(t)},[]);
  const remaining = Math.max(0, (candles.length ? Date.parse(candles.at(-1)!.time) + TIMEFRAME_MS[timeframe] : 0) - (clock || Date.now()));

  function anchorFromEvent(event: { clientX: number; clientY: number; currentTarget: HTMLDivElement }): Anchor | null {
    if(!visible.length)return null;
    const rect=event.currentTarget.getBoundingClientRect();
    const {left,top,plotW,chartH}=chartGeometry(size.width,size.height,indicators);
    const {lo,hi,range}=priceExtent;
    const px=(event.clientX-rect.left)*size.width/rect.width, py=(event.clientY-rect.top)*size.height/rect.height;
    if(px<left||px>left+plotW||py<top||py>top+chartH)return null;
    const index=Math.max(0,Math.min(visible.length-1,Math.floor((px-left)/plotW*visible.length)));
    return {index:viewport.start+index,time:visible[index]?.time,price:Math.max(lo,Math.min(hi,hi-(py-top)/chartH*range))};
  }
  function applyTool(event: React.PointerEvent<HTMLDivElement>) {
    const a=anchorFromEvent(event); if(!a||tool==="cursor")return;
    if(tool==="erase"){
      if(!drawings.length)return;
      let best=0,dist=Infinity;
      drawings.forEach((d,i)=>{const dd=Math.abs(d.a.index-a.index)+Math.abs(d.a.price-a.price)/Math.max(1,Math.abs(a.price));if(dd<dist){dist=dd;best=i}});
      commit(drawings.filter((_,i)=>i!==best));return;
    }
    if(tool==="hline"||tool==="vline"||tool==="text"){
      const text=tool==="text"?window.prompt("Chart annotation")??"":undefined;
      commit([...drawings,{id:crypto.randomUUID(),tool,a,text}]);return;
    }
    if(!pending){setPending(a);return}
    commit([...drawings,{id:crypto.randomUUID(),tool,a:pending,b:a}]);setPending(null);
  }

  function openQuickDraw(anchor: Anchor, x: number, y: number) {
    setPending(null);
    setPickQuickDraw(false);
    setQuickDraw({anchor,x,y});
  }
  function chooseQuickDraw(next: "hline" | "vline" | "trend" | "fib") {
    if (!quickDraw) return;
    if (next === "hline" || next === "vline") {
      commit([...drawings,{id:crypto.randomUUID(),tool:next,a:quickDraw.anchor}]);
      setTool("cursor");
    } else {
      setTool(next);
      setPending(quickDraw.anchor);
    }
    setQuickDraw(null);
    stageRef.current?.focus();
  }

  const toggle=(key:Indicator)=>save(installed,changeScope(choices,key,instrumentId,all));

  const [expanded,expand]=useState(false);
  useEffect(()=>{
    if(!expanded)return;
    const old=document.body.style.overflow;
    document.body.style.overflow="hidden";
    const leave=()=>{if(!document.fullscreenElement)expand(false)};
    const key=(e:KeyboardEvent)=>{if(e.key==="Escape")expand(false)};
    document.addEventListener("fullscreenchange",leave);
    document.addEventListener("keydown",key);
    return ()=>{document.body.style.overflow=old;document.removeEventListener("fullscreenchange",leave);document.removeEventListener("keydown",key)};
  },[expanded]);
  const geometry=chartGeometry(size.width,size.height,indicators);
  const entries=lines.filter(l=>l.exit).sort((a,b)=>b.price-a.price);
  let lastY=-42;
  return <div ref={wrapperRef} className="zx-terminal-canvas zt-canvas" data-expanded={expanded}>
    {message&&<p role="alert">{message}</p>}
    <div className="zt-header">
      <div><strong>{symbol}</strong> <small>{timeframe}{snapshot?" · Delayed":""}</small><b>{livePrice!=null?fmt(livePrice):"—"}</b></div>
      <button onClick={()=>{
        if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{});
        else if(!expanded)void wrapperRef.current?.requestFullscreen?.().catch(()=>{});
        expand(!expanded)
      }}>{expanded?"Close":"Full chart"}</button>
      <details className="neo-tools"><summary>Tools</summary>
      <div className="zt-menu">
    {items.length>0&&<div className="z-study"><span>{marks.length?marks.map(m=>m.name+" · "+(m.lines.length?m.label:m.rule===6?"Waiting for volume":"Waiting for closed candles")).join(" · "):"Strategies hidden"}</span><button disabled={busy} onClick={()=>void save(installed.map(s=>items.includes(s)?{...s,hidden:!!marks.length}:s))}>{marks.length?"Hide":"Show all"}</button></div>}
    <div className="zx-chart-toolbar">
      <button onClick={()=>setVisibleCount(v=>Math.max(10,Math.round(v*.8)))} className="rounded border border-[#F1DDE0] px-2 py-1" aria-label="Zoom in">Zoom +</button>
      <button onClick={()=>setVisibleCount(v=>Math.min(300,Math.round(v*1.25)))} className="rounded border border-[#F1DDE0] px-2 py-1" aria-label="Zoom out">Zoom -</button>
      <button onClick={()=>{setVisibleCount(size.width<600?38:72);setPan(0)}} className="rounded border border-[#F1DDE0] px-2 py-1">Fit</button>
      <button onClick={()=>setPan(viewport.pan+Math.max(1,Math.round(viewport.count/3)))} disabled={viewport.pan>=candles.length-viewport.count} aria-label="Earlier candles">←</button>
      <button onClick={()=>setPan(Math.max(0,viewport.pan-Math.max(1,Math.round(viewport.count/3))))} disabled={viewport.pan===0} aria-label="Later candles">→</button>
      <button onClick={()=>setPan(0)}>Latest</button>
      <button aria-pressed={showAnalysis} onClick={()=>setShowAnalysis(v=>!v)}>Analysis</button>
    </div>
    <div className="zx-chart-toolbar" role="group" aria-label="Apply indicators to">
      <strong>Indicators</strong>
      <button onClick={()=>applyAll(false)} aria-pressed={!all}>This chart · {symbol}</button>
      <button onClick={()=>applyAll(true)} aria-pressed={all}>All charts</button>
    </div>
    <div className="zx-chart-toolbar">
      {names.map(k=>{
       const global=choices.some(c=>c.name===k&&!c.chart);
       const active=all?global:manual.has(k);
       return <button key={k} disabled={!ready||busy||(!all&&global)} onClick={()=>void toggle(k)} aria-pressed={active}>{k.toUpperCase()}{global&&!all?" · All":""}</button>
      })}
    </div>
    <div className="zx-chart-toolbar">
      {(["cursor","trend","hline","vline","ray","rect","fib","text","erase"] as Tool[]).map(k=><button key={k} onClick={()=>{setTool(k);setPending(null);setQuickDraw(null);setPickQuickDraw(false)}} aria-pressed={tool===k} aria-label={toolLabels[k]} title={toolLabels[k]} className={`rounded border px-2 py-1 ${tool===k?"border-[#F1DDE0] bg-[#F1DDE0]":"border-[#F1DDE0]"}`}>{toolLabels[k]}</button>)}
      <button type="button" aria-pressed={pickQuickDraw} className="rounded border px-2 py-1" onClick={()=>{setPickQuickDraw(v=>!v);setPending(null);setQuickDraw(null);setTool("cursor");}}>Quick draw</button>
      {pickQuickDraw&&<span role="status">Tap the chart at the price to draw.</span>}
      <button onClick={undo} className="rounded border border-[#F1DDE0] px-2 py-1">Undo</button>
      <button onClick={redoOnce} className="rounded border border-[#F1DDE0] px-2 py-1">Redo</button>
      <button onClick={()=>{if(drawings.length&&window.confirm("Clear all drawings for this chart?"))commit([])}} className="rounded border border-[#F1DDE0] px-2 py-1">Clear</button>
      {pending?<span className="px-2 py-1 text-[#421B29]">Select second point…</span>:null}
    </div>
    <div className="zx-chart-ohlc" data-visible-count={viewport.count} data-history-offset={viewport.pan} data-drawing-count={drawings.length}>
      {hovered?<><span>{new Date(hovered.time).toLocaleString()}</span><span>O {fmt(hovered.open)}</span><span>H {fmt(hovered.high)}</span><span>L {fmt(hovered.low)}</span><span>C {fmt(hovered.close)}</span><span>V {fmt(Number(hovered.volume??0))}</span></>:<span>No candles</span>}
      <span className="ml-auto">Candle {Math.floor(remaining/60000).toString().padStart(2,"0")}:{Math.floor((remaining%60000)/1000).toString().padStart(2,"0")}</span>
    </div>
      </div></details></div>
    <div ref={stageRef} className="zx-pro-chart-stage relative w-full touch-none select-none" style={{height:`max(${Math.min(height, 410 + (indicators.has("volume")?64:0) + (indicators.has("rsi")?75:0) + (indicators.has("macd")?75:0) + (indicators.has("atr")?65:0))}px, var(--chart-space,55dvh))`}}
      tabIndex={0} role="group" aria-label="Interactive candlestick chart. Right click or press Shift F10 for drawing tools."
      onContextMenu={e=>{ e.preventDefault(); const a=anchorFromEvent(e); if(a){ const r=e.currentTarget.getBoundingClientRect(); openQuickDraw(a,(e.clientX-r.left)*size.width/r.width,(e.clientY-r.top)*size.height/r.height); } }}
      onKeyDown={e=>{if(e.key==="Escape"){setPickQuickDraw(false);setQuickDraw(null);setPending(null);setTool("cursor");return;} if(e.target!==e.currentTarget)return; if((e.shiftKey&&e.key==="F10")||e.key==="ContextMenu"){e.preventDefault();const r=e.currentTarget.getBoundingClientRect(),g=chartGeometry(r.width,r.height,indicators);const a=anchorFromEvent({clientX:r.left+g.left+g.plotW/2,clientY:r.top+g.top+g.chartH/2,currentTarget:e.currentTarget});if(a)openQuickDraw(a,g.left+g.plotW/2,g.top+g.chartH/2);}}}
      onWheel={e=>{setVisibleCount(v=>Math.max(10,Math.min(300,Math.round(v*(e.deltaY>0?1.15:.87)))));}}
      onPointerDown={e=>{
        if(e.button!==0 || (e.target instanceof Element && e.target.closest("[data-quick-draw]")))return;
        if(quickDraw){setQuickDraw(null);return;}
        if(pickQuickDraw){const a=anchorFromEvent(e);if(a){const r=e.currentTarget.getBoundingClientRect();openQuickDraw(a,(e.clientX-r.left)*size.width/r.width,(e.clientY-r.top)*size.height/r.height);}return;}
        pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
        e.currentTarget.setPointerCapture(e.pointerId);
        if(pointers.current.size===2){const pts=[...pointers.current.values()];pinch.current={distance:Math.max(1,Math.hypot(pts[0]!.x-pts[1]!.x,pts[0]!.y-pts[1]!.y)),count:viewport.count};drag.current=null;return;}
        if(tool!=="cursor"){applyTool(e);return;}
        drag.current={x:e.clientX,pan:viewport.pan};
      }}
      onPointerMove={e=>{
        const rect=e.currentTarget.getBoundingClientRect(),g=chartGeometry(size.width,size.height,indicators);
        const idx=Math.floor(((e.clientX-rect.left)*size.width/rect.width-g.left)/g.plotW*visible.length);
        setHoverIndex(idx>=0&&idx<visible.length?idx:null);
        if(!pointers.current.has(e.pointerId))return;
        pointers.current.set(e.pointerId,{x:e.clientX,y:e.clientY});
        if(pointers.current.size===2&&pinch.current){const pts=[...pointers.current.values()];const d=Math.max(1,Math.hypot(pts[0]!.x-pts[1]!.x,pts[0]!.y-pts[1]!.y));setVisibleCount(Math.max(10,Math.min(300,Math.round(pinch.current.count*pinch.current.distance/d))));return;}
        if(drag.current){const slot=Math.max(1,g.plotW*rect.width/size.width/Math.max(1,visible.length));setPan(chartViewport(candles.length,visibleCount,drag.current.pan+Math.round((e.clientX-drag.current.x)/slot)).pan);}
      }}
      onPointerUp={e=>{pointers.current.delete(e.pointerId);drag.current=null;pinch.current=null;}}
      onPointerCancel={e=>{pointers.current.delete(e.pointerId);drag.current=null;pinch.current=null;}}
      onPointerLeave={()=>setHoverIndex(null)}>
      {entries.map((line,i)=>{
        const y=geometry.top+geometry.chartH*(priceExtent.hi-line.price)/priceExtent.range;
        lastY=Math.max(lastY+42,Math.min(geometry.top+geometry.chartH-42*(entries.length-i),Math.max(geometry.top,y-19)));
        return <div key={line.id} className="zt-position" title={line.label+" · Entry and P&L"} style={{top:lastY}} onPointerDown={e=>e.stopPropagation()} onPointerUp={e=>e.stopPropagation()}>
          <span>{y<geometry.top?"↑ ":y>geometry.top+geometry.chartH?"↓ ":""}{fmt(line.price)}</span>
          <b data-loss={(line.pnl??0)<0}>{line.exit?.mode==="paper"?"₹":""}{line.pnl==null?"—":(line.pnl>=0?"+":"")+fmt(line.pnl)}</b>
          <button aria-label={"Exit "+line.exit?.mode+" "+symbol} disabled={!!exitBusyId} onClick={()=>onExitPriceLine?.(line)}>{exitBusyId===line.id?"…":"×"}</button>
        </div>
      })}
      <canvas ref={canvasRef} className="absolute inset-0" aria-label={symbol + " candlestick chart"}/>
      {quickDraw && <div data-quick-draw role="group" aria-label="Quick drawing tools" className="x1-luxury-panel absolute z-20 flex flex-col gap-2 p-3" style={{left:Math.max(0,Math.min(quickDraw.x,size.width-220)),top:Math.max(0,Math.min(quickDraw.y,size.height-300)),width:Math.min(220,size.width)}} onPointerDown={e=>e.stopPropagation()} onContextMenu={e=>{e.preventDefault();e.stopPropagation();}}>
        <strong>Draw at selected price</strong>
        {(["hline","vline","trend","fib"] as const).map(k=><button key={k} type="button" className="zx-secondary-action" onClick={()=>chooseQuickDraw(k)}>{toolLabels[k]}</button>)}
        <button type="button" className="zx-secondary-action" onClick={()=>{setQuickDraw(null);stageRef.current?.focus();}}>Cancel</button>
      </div>}
    </div>
  </div>;
}
