"use client";
import { ErrorState } from "@/components/system/ErrorState";
export default function Error({reset}:{error:Error&{digest?:string};reset:()=>void}){return <main className="p-6"><ErrorState message="We could not load this page. Please try again." retry={reset}/></main>}
