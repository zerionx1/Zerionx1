import Link from "next/link";
import type {ReactNode} from "react";
import {ShieldCheck} from "lucide-react";
export function AuthShell({eyebrow,title,description,children}:{eyebrow:string;title:string;description:string;children:ReactNode}){return <main className="auth-page"><Link href="/" className="auth-page__brand"><img src="/zerion-x1-mark.svg" width={38} height={38} alt=""/>ZERION X1</Link><section className="auth-card"><div className="auth-card__intro"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p>{description}</p></div>{children}<div className="auth-card__security"><ShieldCheck/><p>Never share broker passwords, OTPs or API secrets here.</p></div></section></main>;}
