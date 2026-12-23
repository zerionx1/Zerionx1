"use client";
import {useEffect,useRef} from "react";
import {OAUTH_CONSENT_KEY} from "@/lib/auth/account-consent";import {createBrowserSupabaseClient} from "@/lib/supabase/client";
export function AuthSessionBridge(){const last=useRef("");useEffect(()=>{let active=true;let supabase:ReturnType<typeof createBrowserSupabaseClient>;try{supabase=createBrowserSupabaseClient()}catch{return;}
 async function push(token:string|null){if(!active||window.location.pathname==="/auth/callback"||token&&token===last.current)return;try{const r=await fetch("/api/auth/sync",token?{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({accessToken:token})}:{method:"DELETE",credentials:"same-origin"});if(active&&r.ok)last.current=token??"";}catch{}}
 const sync=()=>{if(!document.hidden)void supabase.auth.getSession().then(({data})=>data.session?.access_token?push(data.session.access_token):undefined).catch(()=>{});};
 sync();const {data}=supabase.auth.onAuthStateChange((_event,session)=>{if(session?.access_token||_event==="SIGNED_OUT")void push(session?.access_token??null)});document.addEventListener("visibilitychange",sync);window.addEventListener("online",sync);return()=>{active=false;data.subscription.unsubscribe();document.removeEventListener("visibilitychange",sync);window.removeEventListener("online",sync)};},[]);return null;}
