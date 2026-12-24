'use client';
import { useEffect } from 'react';
export function RouteActivityTracker(){
  useEffect(()=>{
    // Remove legacy full URLs. The installed app now stores only recent screen names.
    try {localStorage.removeItem("zx1:last-route")}catch{}
  },[]);
  return null;
}
