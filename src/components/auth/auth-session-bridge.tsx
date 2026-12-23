"use client";
import {useEffect,useRef} from "react";import {createBrowserSupabaseClient} from "@/lib/supabase/client";
export function AuthSessionBridge(){const last=useRef("");useEffect(()=>{let active=true;let supabase:ReturnType<typeof createBrowserSupabaseClient>;try{supabase=createBrowserSupabaseClient()}catch{return;}
 async function push(token:string|null){if(!active||token&&token===last.current)return;try{const r=await fetch("/api/auth/sync",token?{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({accessToken:token})}:{method:"DELETE",credentials:"same-origin"});if(active&&r.ok)last.current=token??"";}catch{}}
 const sync=()=>{if(!document.hidden)void supabase.auth.getSession().then(({data})=>push(data.session?.access_token??null)).catch(()=>{});};
 sync();const {data}=supabase.auth.onAuthStateChange((_event,session)=>{void push(session?.access_token??null)});document.addEventListener("visibilitychange",sync);window.addEventListener("online",sync);return()=>{active=false;data.subscription.unsubscribe();document.removeEventListener("visibilitychange",sync);window.removeEventListener("online",sync)};},[]);return null;}
