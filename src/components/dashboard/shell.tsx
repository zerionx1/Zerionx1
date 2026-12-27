"use client";
import {screenHistory} from "@/lib/activity/screen-history";
import Link from "next/link";
import {usePathname,useRouter,useSearchParams} from "next/navigation";
import {useState,useEffect,useRef,type ReactNode} from "react";
import {Bell,ChartCandlestick,ChartNoAxesCombined,Wallet,Home,Menu,X,Layers,Notebook,ShieldCheck,SlidersHorizontal,Globe,Plug,Bookmark,LogOut,PanelsTopLeft,ArrowUpRight,History} from "lucide-react";
import {TradingMode,SwitchMode,type Mode} from "@/components/mobile/trading-mode";
import {ZerionCoreScanRuntime} from "@/components/alerts/zerion-core-scan-runtime";
import {DeterministicMarketAlertRuntime} from "@/components/alerts/deterministic-market-alert-runtime";
import {DynamicTrailingRuntime} from "@/components/risk/dynamic-trailing-runtime";
import {createBrowserSupabaseClient} from "@/lib/supabase/client";
const tabs=[["Home","",Home],["Charts","/charts",ChartCandlestick],["Strategies","/strategies",Layers],["Positions","/positions",Wallet]] as const;
const menu=[["AI chat","/ai",PanelsTopLeft],["Option chain","/markets/fno",Layers],["Markets","/markets",Globe],["Watchlist","/watchlists",Bookmark],["Brokers","/brokers",Plug],["Trade ideas","/notifications",Bell],["Risk limits","/risk",ShieldCheck],["Backtests","/backtests",ChartNoAxesCombined],["Journal","/journal",Notebook],["Account","/account",SlidersHorizontal]] as const;
export function DashboardShell({children,owner,founder}:{children:ReactNode;owner:string;founder:boolean}){
 const path=usePathname(),router=useRouter(),dialog=useRef<HTMLDialogElement>(null);
 const [mode,change]=useState<Mode>("paper");
 const [ready,setReady]=useState(false);
 const [logoutError,error]=useState(false);
 const storage="zx-mode-"+owner;
 const params=useSearchParams();
 const visited=useRef(false);
 const [canBack,back]=useState(false);
 useEffect(()=>{
  if(visited.current||history.state?.zxBack)back(true);
  if(visited.current)history.replaceState({...history.state,zxBack:true},"",location.href);
  visited.current=true;
  if(path!=="/dashboard/charts")return;
  try{
   const k=storage+"-chart",saved=sessionStorage.getItem(k);
   if(params.has("symbol")||params.has("instrument"))sessionStorage.setItem(k,params.toString());
   else if(saved)router.replace(path+"?"+new URLSearchParams(saved),{scroll:false});
  }catch{}
 },[params,path,router,storage]);
 const account=mode==="paper"?"/paper":"/live-trading";
 function setMode(m:Mode){
  if(path.startsWith("/dashboard/paper")||path.startsWith("/dashboard/live-trading")||path.startsWith("/dashboard/markets/forex/paper"))router.replace("/dashboard?mode="+m);
  else if(location.search.includes("mode=")){const url=new URL(location.href);url.searchParams.set("mode",m);history.replaceState(null,"",url)}
  change(m);try{sessionStorage.setItem(storage,m)}catch{}
 }
 useEffect(()=>{
  dialog.current?.close();
  screenHistory(owner,path);
  const q=new URLSearchParams(location.search).get("mode");
  let saved:string|null=null;
  try{saved=sessionStorage.getItem(storage)}catch{}
  const next=path.startsWith("/dashboard/live-trading")?"live":path.startsWith("/dashboard/paper")||path.endsWith("/forex/paper")?"paper":q==="live"||q==="paper"?q:saved==="live"?"live":"paper";
  change(next);try{sessionStorage.setItem(storage,next)}catch{}
  setReady(true);
 },[owner,path,storage]);
 async function logout(){
  try{
   const registration=await navigator.serviceWorker?.getRegistration();
   const push=await registration?.pushManager?.getSubscription();
   if(push)await push.unsubscribe();
   const {error}=await createBrowserSupabaseClient().auth.signOut({scope:"local"});
   if(error)throw error;
   try{sessionStorage.removeItem("zx-history-"+owner);sessionStorage.removeItem(storage)}catch{}
   await fetch("/api/auth/sync",{method:"DELETE"});location.replace("/login");
  }catch{error(true)}
 }
 if(!ready)return <main className="z-wait">Opening your workspace…</main>;
 return <TradingMode.Provider value={{owner,mode,setMode}}><div className="z-terminal">
 <ZerionCoreScanRuntime/><DeterministicMarketAlertRuntime/><DynamicTrailingRuntime/>
 <header className="z-bar"><button className="z-icon" aria-label="Main menu" onClick={()=>dialog.current?.showModal()}><Menu/></button>
 <Link href="/dashboard" className="z-brand"><img src="/zerion-x1-mark.svg" width="34" height="34" alt=""/>ZERION X1</Link>
 <div className="z-mode-line"><SwitchMode/><span>{mode==="live"?"Real account":"Virtual funds"}</span></div>
 <Link href="/dashboard/notifications" className="z-icon" aria-label="Notifications"><Bell size={21}/></Link></header>
 <nav className="zx-wide-nav" aria-label="Workspace">{[...tabs,...menu.slice(0,5)].map(([name,to,Icon])=><Link key={to} aria-current={path==="/dashboard"+to?"page":undefined} href={"/dashboard"+to}><Icon size={16}/>{name}</Link>)}</nav>
 <div className="z-content" key={mode}>{path!=="/dashboard"&&<button className="zx-back" onClick={()=>canBack?router.back():router.push("/dashboard")}>← Back</button>}{children}</div>
 <nav aria-label="Main tabs" className="z-dock">{tabs.map(([title,to,Icon])=><Link key={to} href={"/dashboard"+to} aria-current={path==="/dashboard"+to?"page":undefined}><Icon size={21}/>{title}</Link>)}</nav>
 <dialog aria-label="Main menu" className="z-drawer" ref={dialog} onClick={e=>{if(e.target===dialog.current)dialog.current?.close()}}>
 <div><div className="z-row"><h2>Menu</h2><button className="z-icon" aria-label="Close menu" onClick={()=>dialog.current?.close()}><X/></button></div>
 <nav onClick={()=>dialog.current?.close()}>{menu.map(([title,to,Icon])=><Link href={"/dashboard"+to} key={to}><Icon/>{title}</Link>)}
 <Link href={"/dashboard"+account+"/order"}><ArrowUpRight/>{mode==="live"?"Real":"Paper"} order</Link>
 <Link href={"/dashboard"+account+"/history"}><History/>History</Link>
 {founder&&<Link href="/admin/builder"><PanelsTopLeft/>Founder CMS</Link>}</nav>
 <button className="z-solid" onClick={logout}><LogOut size={18}/>Sign out</button>{logoutError&&<p role="alert">Sign out failed. Check your connection and retry.</p>}</div>
 </dialog></div></TradingMode.Provider>
}
