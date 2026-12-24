import "server-only";
import Link from "next/link";
import {adminRest} from "@/lib/supabase/admin-rest";
type Block={title:string;subtitle:string;body:string;button_label:string;button_href:string};
const destinations=new Set(["/login","/signup","/install","/pricing","/about","/faq","/security","/legal/terms","/legal/privacy","/legal/risk-disclosure"]);
export async function PublishedBlocks({slug}:{slug:"home"|"pricing"}){
 if(!process.env.SUPABASE_SERVICE_ROLE_KEY)return null;
 try{
 const rows=await adminRest<Block[]>("cms_blocks_v2?select=title,subtitle,body,button_label,button_href,cms_pages_v2!inner(slug,status)&visible=eq.true&cms_pages_v2.slug=eq."+slug+"&cms_pages_v2.status=eq.published&order=position.asc&limit=24",{signal:AbortSignal.timeout(1800)});
 if(!rows.length)return null;
 return <section className="z-library mx-auto max-w-4xl px-5 py-8">{rows.map((row,i)=><article className="z-card" key={i}><h2>{row.title}</h2>{row.subtitle&&<h3>{row.subtitle}</h3>}<p className="whitespace-pre-line">{row.body}</p>{row.button_label&&destinations.has(row.button_href)&&<Link className="z-solid" href={row.button_href}>{row.button_label}</Link>}</article>)}</section>
 }catch{return null}
}
