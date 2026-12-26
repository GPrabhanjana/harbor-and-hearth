"use client";
import {useEffect,useRef,useState,type PointerEvent} from "react";
import {clampCamera,cameraViewBox,pinchCamera,type Camera} from "@/lib/board-camera";
export function useBoardCamera(width:number,height:number){
  const initial={zoom:1,x:width/2,y:height/2};
  const [camera,setCamera]=useState<Camera>(initial);
  const current=useRef(camera),svg=useRef<SVGSVGElement>(null),points=useRef(new Map<number,{x:number;y:number}>()),dragged=useRef(false);
  const origin=useRef<{x:number;y:number}|null>(null);
  const change=(next:Camera)=>{current.current=clampCamera(next,width,height);setCamera(current.current);};
  useEffect(()=>{current.current={zoom:1,x:width/2,y:height/2};setCamera(current.current);points.current.clear();},[width,height]);
  useEffect(()=>{const clear=()=>points.current.clear();window.addEventListener("blur",clear);return()=>window.removeEventListener("blur",clear);},[]);
  const down=(event:PointerEvent<SVGSVGElement>)=>{
    if(event.pointerType==="mouse"&&event.button!==0)return;
    if(!points.current.size){dragged.current=false;origin.current={x:event.clientX,y:event.clientY};}
    points.current.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if(points.current.size>1)dragged.current=true;
  };
  const move=(event:PointerEvent<SVGSVGElement>)=>{
    const prior=points.current.get(event.pointerId);if(!prior)return;
    const before=[...points.current.values()];
    const next={x:event.clientX,y:event.clientY};
    points.current.set(event.pointerId,next);
    if(origin.current&&Math.hypot(next.x-origin.current.x,next.y-origin.current.y)>8)dragged.current=true;
    if(!dragged.current)return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const after=[...points.current.values()],rect=event.currentTarget.getBoundingClientRect(),c=current.current;
    if(after.length===2){
      const oldDistance=Math.hypot(before[0].x-before[1].x,before[0].y-before[1].y);
      const distance=Math.hypot(after[0].x-after[1].x,after[0].y-after[1].y);
      const oldMid={x:(before[0].x+before[1].x)/2-rect.left-rect.width/2,y:(before[0].y+before[1].y)/2-rect.top-rect.height/2};
      const newMid={x:(after[0].x+after[1].x)/2-rect.left-rect.width/2,y:(after[0].y+after[1].y)/2-rect.top-rect.height/2};
      if(oldDistance>0)change(pinchCamera(c,width,height,rect,oldMid,newMid,distance/oldDistance));
    }else if(c.zoom>1){
      const units=Math.max(width/c.zoom/rect.width,height/c.zoom/rect.height);
      change({...c,x:c.x-(next.x-prior.x)*units,y:c.y-(next.y-prior.y)*units});
    }
  };
  const up=(event:PointerEvent<SVGSVGElement>)=>{
    points.current.delete(event.pointerId);
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return {svg,zoom:camera.zoom,viewBox:cameraViewBox(camera,width,height),
    zoomIn:()=>change({...current.current,zoom:current.current.zoom*1.4}),
    zoomOut:()=>change({...current.current,zoom:current.current.zoom/1.4}),
    fit:()=>change(initial),handlers:{onPointerDown:down,onPointerMove:move,onPointerUp:up,onPointerCancel:up,
      onLostPointerCapture:(event:PointerEvent<SVGSVGElement>)=>{if(event.target===event.currentTarget&&!event.currentTarget.hasPointerCapture(event.pointerId))points.current.delete(event.pointerId);},
      onPointerLeave:(event:PointerEvent<SVGSVGElement>)=>{if(!event.currentTarget.hasPointerCapture(event.pointerId))points.current.delete(event.pointerId);},
      onClickCapture:(event:React.MouseEvent<SVGSVGElement>)=>{if(dragged.current&&event.detail!==0){event.preventDefault();event.stopPropagation();}}}};
}
