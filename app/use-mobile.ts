"use client";
import {useEffect,useState} from "react";
export const COMPACT_QUERY="(max-width: 900px), (max-height: 540px) and (max-width: 1100px), (pointer: coarse) and (max-width: 1100px)";
export function useCompactLayout(){
  const [compact,setCompact]=useState(false);
  useEffect(()=>{const query=matchMedia(COMPACT_QUERY),update=()=>setCompact(query.matches);update();query.addEventListener("change",update);return()=>query.removeEventListener("change",update);},[]);
  return compact;
}
/** Follow the visible viewport when the keyboard/browser chrome changes, without disabling browser zoom. */
export function useAppViewport(){
  useEffect(()=>{
    let frame=0;
    const update=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
      const viewport=window.visualViewport;
      if(viewport&&viewport.scale>1.01)return;
      document.documentElement.style.setProperty("--app-height",(viewport?.height||innerHeight)+"px");
      document.documentElement.style.setProperty("--app-top",(viewport?.offsetTop||0)+"px");
    });};
    update();window.addEventListener("resize",update);visualViewport?.addEventListener("resize",update);visualViewport?.addEventListener("scroll",update);
    return()=>{cancelAnimationFrame(frame);window.removeEventListener("resize",update);visualViewport?.removeEventListener("resize",update);visualViewport?.removeEventListener("scroll",update);};
  },[]);
}
