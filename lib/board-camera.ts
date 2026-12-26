export type Camera={zoom:number;x:number;y:number};
export function segmentDistance(point:{x:number;y:number},a:{x:number;y:number},b:{x:number;y:number}){
  const dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy;
  const t=length?Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/length)):0;
  return Math.hypot(point.x-a.x-t*dx,point.y-a.y-t*dy);
}
export function clampCamera(camera:Camera,width:number,height:number):Camera{
  const zoom=Math.max(1,Math.min(4,camera.zoom)),halfW=width/(zoom*2),halfH=height/(zoom*2);
  return {zoom,x:Math.max(halfW,Math.min(width-halfW,camera.x)),y:Math.max(halfH,Math.min(height-halfH,camera.y))};
}
export function cameraViewBox(camera:Camera,width:number,height:number){
  const c=clampCamera(camera,width,height);
  return [c.x-width/c.zoom/2,c.y-height/c.zoom/2,width/c.zoom,height/c.zoom].join(" ");
}
export function pinchCamera(camera:Camera,width:number,height:number,rect:{width:number;height:number},before:{x:number;y:number},after:{x:number;y:number},ratio:number){
  const zoom=Math.max(1,Math.min(4,camera.zoom*ratio));
  const oldUnits=Math.max(width/camera.zoom/rect.width,height/camera.zoom/rect.height);
  const newUnits=Math.max(width/zoom/rect.width,height/zoom/rect.height);
  return clampCamera({zoom,x:camera.x+before.x*oldUnits-after.x*newUnits,y:camera.y+before.y*oldUnits-after.y*newUnits},width,height);
}
