"use client";
import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";
const nav = [
  {label:"Platform",href:"/#platform"}, {label:"Markets",href:"/#markets"},
  {label:"How it works",href:"/#how-it-works"}, {label:"About",href:"/about"},
  {label:"Pricing",href:"/pricing"}, {label:"Security",href:"/security"},
];
export function MarketingHeader() {
  const [open,setOpen] = useState(false);
  return <header className="zx-site-header">
    <div className="zx-site-header-inner">
      <Link href="/" className="zx-site-brand"><span>ZERION X1</span></Link>
      <nav className="zx-site-nav" aria-label="Main navigation">{nav.map(item=><Link key={item.href} href={item.href}>{item.label}</Link>)}</nav>
      <div className="zx-site-actions"><Link href="/login" className="zx-site-button secondary">Login</Link><Link href="/signup" className="zx-site-button">Get started</Link>
        <button type="button" className="zx-site-menu-toggle" aria-label={open?"Close menu":"Open menu"} aria-expanded={open} aria-controls="zx-site-mobile-menu" onClick={()=>setOpen(v=>!v)}>{open?<X size={20}/>:<Menu size={20}/>}</button>
      </div>
    </div>
    {open&&<nav id="zx-site-mobile-menu" className="zx-site-menu" aria-label="Mobile navigation">{[...nav,{label:"Login",href:"/login"},{label:"Create account",href:"/signup"}].map(item=><Link key={item.href} href={item.href} onClick={()=>setOpen(false)}>{item.label}</Link>)}</nav>}
  </header>;
}
