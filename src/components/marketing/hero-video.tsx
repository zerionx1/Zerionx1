"use client";
import {useEffect,useRef,useState} from "react";
import {Pause,Play} from "lucide-react";
export function HeroVideo(){const video=useRef<HTMLVideoElement>(null);const [playing,setPlaying]=useState(false);
useEffect(()=>{const v=video.current;if(!v)return;const media=window.matchMedia("(prefers-reduced-motion: reduce)");const update=()=>{if(media.matches)v.pause();else void v.play().catch(()=>{});};update();media.addEventListener("change",update);return()=>media.removeEventListener("change",update)},[]);
return <div className="zx-hero-media"><video ref={video} muted loop playsInline preload="metadata" aria-hidden="true" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)}><source src="/media/zerion-x1-loop.mp4" type="video/mp4"/></video><div className="zx-hero-shade"/><button className="zx-video-control" type="button" aria-label={playing?"Pause hero video":"Play hero video"} onClick={()=>{const v=video.current;if(!v)return;if(v.paused)void v.play().catch(()=>{});else v.pause();}}>{playing?<Pause size={17}/>:<Play size={17}/>}</button></div>;}
