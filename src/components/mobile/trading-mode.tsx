"use client";
import {createContext,useContext} from "react";
export type Mode="live"|"paper";
export const TradingMode=createContext<{owner:string;mode:Mode;setMode:(m:Mode)=>void}>({owner:"",mode:"paper",setMode:()=>{}});
export const useTradingMode=()=>useContext(TradingMode);
export function SwitchMode(){
 const {mode,setMode}=useTradingMode();
 return <div className="z-mode" role="group" aria-label="Account mode">{(["paper","live"] as const).map(m=><button key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{m==="paper"?"Paper":"Real"}</button>)}</div>
}
