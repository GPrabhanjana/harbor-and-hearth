import assert from "node:assert/strict";
import {applyAction,createPlayer,createRoom,validateSettings,legalSettlementVertices,legalRoadEdges,legalCityVertices,resourceSupply,RESOURCES,type GameState,type Inventory,type Resource} from "../lib/game.ts";
const costs={city:{grain:2,ore:3},settlement:{lumber:1,brick:1,grain:1,wool:1},road:{lumber:1,brick:1},dev:{grain:1,wool:1,ore:1}};
let seed=901;const random=Math.random;Math.random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
function sum(cards:Inventory){return RESOURCES.reduce((n,r)=>n+cards[r],0);}
function drive(s:GameState){
 const actor=s.players[s.turnIndex].id;
 const doAction=(type:string,data:any={})=>applyAction(s,actor,type,data);
 const raider=()=>{
  const candidates=s.board!.tiles.filter(t=>t.id!==s.robberTile);
  const tile=candidates.sort((a,b)=>s.buildings.filter(x=>b.vertices.includes(x.vertex)&&x.owner!==actor).length-s.buildings.filter(x=>a.vertices.includes(x.vertex)&&x.owner!==actor).length)[0];
  const victim=s.buildings.find(b=>tile.vertices.includes(b.vertex)&&b.owner!==actor&&sum(s.players.find(p=>p.id===b.owner)!.resources)>0)?.owner;
  doAction("moveRobber",{tile:tile.id,victim});
 };
 if(s.stage==="roll")doAction("roll");
 if(s.winnerId)return;
 for(const [id,n] of Object.entries(s.pendingDiscards||{})){
  const cards:Partial<Inventory>={};let left=n;const p=s.players.find(p=>p.id===id)!;
  for(const r of [...RESOURCES].sort((a,b)=>p.resources[b]-p.resources[a])){cards[r]=Math.min(left,p.resources[r]);left-=cards[r]!;}
  applyAction(s,id,"discard",{cards});
 }
 if(s.mustMoveRobber)raider();
 for(let step=0;step<12&&!s.winnerId;step++){
  const p=s.players.find(p=>p.id===actor)!;
  const dev=p.devCards.find(c=>p.devCards.filter(x=>x===c).length>(p.newDevCards||[]).filter(x=>x===c).length);
  if(dev&&!p.playedDev){
   if(dev==="knight"){doAction("playDev",{card:dev});if(s.mustMoveRobber)raider();continue;}
   if(dev==="monopoly"){const resource=[...RESOURCES].sort((a,b)=>s.players.filter(x=>x.id!==actor).reduce((n,x)=>n+x.resources[b]-x.resources[a],0))[0];doAction("playDev",{card:dev,resource});continue;}
   if(dev==="plenty"){const choices=RESOURCES.flatMap(r=>Array(Math.min(s.bank[r],2)).fill(r));if(choices.length>=2){doAction("playDev",{card:dev,a:choices[0],b:choices[1]});continue;}}
   if(dev==="road_building"&&legalRoadEdges(s,actor).length){doAction("playDev",{card:dev});continue;}
  }
  if(s.freeRoads>0){const edge=legalRoadEdges(s,actor)[0];if(edge){doAction("buildRoad",{edge});continue;}}
  const city=legalCityVertices(s,actor)[0],settlement=legalSettlementVertices(s,actor,false)[0],road=legalRoadEdges(s,actor)[0];
  const options=[
   ...(city?[{type:"buildCity",data:{vertex:city},cost:costs.city}]:[]),
   ...(settlement?[{type:"buildSettlement",data:{vertex:settlement},cost:costs.settlement}]:[]),
   ...(s.devDeck.length?[{type:"buyDev",data:{},cost:costs.dev}]:[]),
   ...(road?[{type:"buildRoad",data:{edge:road},cost:costs.road}]:[])
  ];
  const affordable=options.find(o=>RESOURCES.every(r=>p.resources[r]>=((o.cost as Partial<Inventory>)[r]||0)));
  if(affordable){doAction(affordable.type,affordable.data);continue;}
  let exchanged=false;
  for(const option of options){
   const cost=option.cost as Partial<Inventory>,receive=RESOURCES.find(r=>p.resources[r]<(cost[r]||0)&&s.bank[r]>0);
   if(!receive)continue;
   for(const give of RESOURCES){
    if(give===receive)continue;
    const kinds=s.board!.ports.filter(port=>{const edge=s.board!.edges.find(e=>e.id===port.edge)!;return s.buildings.some(b=>b.owner===actor&&(b.vertex===edge.a||b.vertex===edge.b));}).map(port=>port.kind);
    const rate=kinds.includes(give)?2:kinds.includes("any")?3:4;
    if(p.resources[give]-(cost[give]||0)>=rate){doAction("bankTrade",{give,receive});exchanged=true;break;}
   }
   if(exchanged)break;
  }
  if(!exchanged)break;
 }
 if(!s.winnerId)doAction("endTurn");
}
try{
 let completed=0,totalTurns=0;
 for(const [size,shape,count] of [["compact","classic",3],["standard","lagoon",4],["expanded","crescent",5],["large","twin",6],["vast","crossroads",7],["grand","frontier",8]] as const){
  const s=createRoom("SIM"+completed+"42","Bot 0","p0","t0",validateSettings({maxPlayers:count,mapSize:size,mapShape:shape,targetPoints:8}));
  for(let i=1;i<count;i++)s.players.push(createPlayer("p"+i,"t"+i,"Bot "+i,i));
  applyAction(s,"p0","start",{});
  while(s.stage==="setup"){
   const actor=s.players[s.turnIndex].id;
   const spots=legalSettlementVertices(s,actor,true);
   const weight=(id:string)=>s.board!.tiles.filter(t=>t.vertices.includes(id)).reduce((n,t)=>n+(t.number?6-Math.abs(7-t.number):0),0);
   const vertex=spots.sort((a,b)=>weight(b)-weight(a))[0];applyAction(s,actor,"buildSettlement",{vertex});
   applyAction(s,actor,"buildRoad",{edge:legalRoadEdges(s,actor)[0]});
  }
  let turns=0;
  while(!s.winnerId&&turns++<700){
   drive(s);
   for(const r of RESOURCES){assert.equal(s.bank[r]+s.players.reduce((n,p)=>n+p.resources[r],0),resourceSupply(count),"card conservation "+r);assert.ok(s.bank[r]>=0);assert.ok(s.players.every(p=>Number.isInteger(p.resources[r])&&p.resources[r]>=0));}
   assert.equal(new Set(s.buildings.map(b=>b.vertex)).size,s.buildings.length);
   assert.equal(new Set(s.roads.map(r=>r.edge)).size,s.roads.length);
  }
  assert.ok(s.winnerId,size+" "+shape+" must finish");assert.equal(s.status,"finished");
  assert.throws(()=>applyAction(s,s.winnerId!,"roll",{}),/not active/i);
  totalTurns+=turns;completed++;
  console.log(size+" "+shape+": "+count+" seats, "+turns+" turns, winner "+s.winnerId);
 }
 console.log(completed+" complete simulations passed, "+totalTurns+" total turns with conservation, occupancy, and terminal-state checks.");
}finally{Math.random=random;}
