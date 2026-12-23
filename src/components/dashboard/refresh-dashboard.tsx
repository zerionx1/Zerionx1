"use client";
import {useRouter} from "next/navigation";import {useTransition} from "react";
export function RefreshDashboard(){const router=useRouter();const [pending,startTransition]=useTransition();return <button type="button" className="zx-primary-action" disabled={pending} onClick={()=>startTransition(()=>router.refresh())}>{pending?"Refreshing…":"Retry account data"}</button>}
