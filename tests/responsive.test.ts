import assert from "node:assert/strict";
import {clampCamera,cameraViewBox,pinchCamera,segmentDistance} from "../lib/board-camera.ts";
for(const [width,height] of [[600,700],[980,988],[1200,600]]){
 for(const zoom of [-3,0,1,1.4,2,4,10]){
  for(const x of [-1000,0,width/2,5000])for(const y of [-1000,0,height/2,5000]){
   const c=clampCamera({zoom,x,y},width,height),box=cameraViewBox(c,width,height).split(" ").map(Number);
   assert(c.zoom>=1&&c.zoom<=4);assert(box[0]>=-1e-8&&box[1]>=-1e-8);
   assert(box[0]+box[2]<=width+1e-8&&box[1]+box[3]<=height+1e-8);
  }
 }
}
const camera={zoom:2,x:500,y:500},rect={width:400,height:400},before={x:50,y:20},after={x:60,y:30};
const next=pinchCamera(camera,1000,1000,rect,before,after,1.25);
const worldBefore={x:camera.x+before.x*1.25,y:camera.y+before.y*1.25};
const newUnits=1000/next.zoom/400;
assert(Math.abs(next.x+after.x*newUnits-worldBefore.x)<1e-8);
assert(Math.abs(next.y+after.y*newUnits-worldBefore.y)<1e-8);
assert.equal(segmentDistance({x:5,y:2},{x:0,y:0},{x:10,y:0}),2);
assert.equal(segmentDistance({x:15,y:0},{x:0,y:0},{x:10,y:0}),5);
assert.equal(segmentDistance({x:3,y:4},{x:0,y:0},{x:0,y:0}),5);
console.log("Responsive mechanics passed: bounded cameras, anchored pinch, and road hit-distance geometry.");

