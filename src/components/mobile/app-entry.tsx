"use client";
import {createContext,useContext,useEffect,useState,type ReactNode} from "react";
import Link from "next/link";
import {Download, Smartphone} from "lucide-react";
import {createBrowserSupabaseClient} from "@/lib/supabase/client";

export function installed(){
 return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & {standalone?:boolean}).standalone===true;
}
export function afterLogin(){
 return installed()?"/dashboard":"/install";
}
type Prompt=Event & {prompt:()=>Promise<void>;userChoice:Promise<{outcome:string}>};
const InstallContext=createContext<Prompt|null>(null);
export function AppEntry({children}:{children:ReactNode}){
 const [prompt,setPrompt]=useState<Prompt|null>(null);
 useEffect(()=>{
  const ready=(e:Event)=>{e.preventDefault();setPrompt(e as Prompt)};
  const done=()=>setPrompt(null);
  window.addEventListener("beforeinstallprompt",ready);
  window.addEventListener("appinstalled",done);
  if("serviceWorker" in navigator)void navigator.serviceWorker.register("/zerion-push-sw.js",{scope:"/"}).catch(()=>{});
  if(installed()&&window.location.pathname==="/"&&!window.location.hash&&!location.search)location.replace("/install");
  return ()=>{window.removeEventListener("beforeinstallprompt",ready);window.removeEventListener("appinstalled",done)};
 },[]);
 return <InstallContext.Provider value={prompt}>{children}</InstallContext.Provider>;
}
export function AppOnly({children}:{children:ReactNode}){
 const [show,setShow]=useState(false);
 useEffect(()=>{
  if(!installed()){location.replace("/install");return}
  setShow(true);
 },[]);
 return show?<>{children}</>:<main className="z-wait"><Link href="/install">Open Zerion X1</Link></main>;
}
export function InstallApp(){
 const prompt=useContext(InstallContext);
 const [state,setState]=useState<"loading"|"ios"|"browser"|"done"|"retry">("loading");
 const [used,setUsed]=useState(false);
 useEffect(()=>{
  if(!installed()){
   setState(/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1?"ios":"browser");
   const done=()=>setState("done");
   window.addEventListener("appinstalled",done);
   return ()=>window.removeEventListener("appinstalled",done);
  }
  const abort=new AbortController();
  async function resume(){
   try{
    const {data,error}=await createBrowserSupabaseClient().auth.getSession();
    if(abort.signal.aborted)return;
    if(error||!data.session){location.replace("/login");return}
    const response=await fetch("/api/auth/sync",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({accessToken:data.session.access_token}),signal:abort.signal});
    if(response.status===401||response.status===403){location.replace("/login");return}
    if(!response.ok)throw Error();
    const route=new URLSearchParams(location.search).get("open");
    location.replace(route==="charts"||route==="positions"?"/dashboard/"+route:"/dashboard");
   }catch{if(!abort.signal.aborted)setState("retry")}
  }
  void resume();return ()=>abort.abort();
 },[]);
 async function install(){
  if(!prompt||used)return;
  setUsed(true);
  try{await prompt.prompt(); if((await prompt.userChoice).outcome==="accepted")setState("done")}catch{setState("browser")}
 }
 return <main className="z-entry"><section className="z-card z-install">
 <Link href="/" className="z-brand"><img src="/zerion-x1-mark.svg" width="44" height="44" alt=""/>ZERION X1</Link>
 <Smartphone size={52} strokeWidth={1.3}/>
 {state==="loading"?<h1>Opening your app…</h1>:state==="retry"?<><h1>Can’t connect</h1><button className="z-solid" onClick={()=>location.reload()}>Try again</button><Link href="/login">Sign in</Link></>:state==="done"?<><h1>Open Zerion X1</h1><p>Tap the Zerion X1 icon on your home screen to continue.</p></>:<>
 <h1>Get the app</h1><p>Open your charts, positions and strategies from your home screen.</p>
 {prompt&&!used?<button className="z-solid" onClick={install}><Download size={18}/>Install Zerion X1</button>:state==="ios"?<p>In Safari, tap <b>Share → Add to Home Screen</b>. Turn on <b>Open as Web App</b> and tap <b>Add</b>.</p>:<p>Open this page in Chrome on your phone. Tap <b>⋮ → Add to Home screen → Install</b>.</p>}
 <p>Launch Zerion X1 and sign in with the same account.</p>
 <Link href="/login">Sign in on the website</Link></>}
 </section></main>
}
