import assert from "node:assert/strict";
import {createBoard,MAP_SIZES,MAP_SIZE_KEYS,MAP_SHAPE_KEYS,mapBalance,viableStartingCapacity,oceanEdges,mapCoordinates,recommendMap,resourceSupply,scaledProgressDeck} from "../lib/maps.ts";
import {applyAction,createRoom,createPlayer,validateSettings,legalSettlementVertices,legalRoadEdges,RESOURCES,type MapSize,type MapShape} from "../lib/game.ts";
const adjacent=(a:{q:number;r:number},b:{q:number;r:number})=>Math.max(Math.abs(a.q-b.q),Math.abs(a.r-b.r),Math.abs(a.q+a.r-b.q-b.r))===1;
let generated=0,starts=0;
for(const size of MAP_SIZE_KEYS)for(const shape of MAP_SHAPE_KEYS){
 const profile=MAP_SIZES[size],coords=mapCoordinates(size,shape),seen=new Set([coords[0]]);
 for(const c of seen)for(const other of coords)if(adjacent(c,other))seen.add(other);
 assert.equal(seen.size,profile.tiles,"all land is road-connected");
 assert.ok(coords.every(c=>coords.filter(other=>adjacent(c,other)).length>=2),"no dangling single-neighbor tiles");
 for(let seed=0;seed<24;seed++){
  const board=createBoard(size,"MAP-"+seed,"balanced",shape),report=mapBalance(board);
  assert.equal(board.tiles.length,profile.tiles);
  assert.equal(new Set(board.tiles.map(t=>t.q+","+t.r)).size,profile.tiles);
  assert.equal(board.ports.length,profile.ports);
  assert.ok(report.viableStarts>=profile.players*2+2,"spare high-quality nonadjacent inland starts: "+size+" "+shape);
  assert.ok(report.resourceYieldSpread<=1.25,"resource production per tile is balanced");
  assert.ok(report.maxStartingYield<=12,"no overpowered inland starting junction");
  assert.ok(board.tiles.filter(t=>t.terrain==="desert").every(t=>t.number===null));
  assert.ok(board.tiles.filter(t=>t.terrain!=="desert").every(t=>t.number&&t.number>=2&&t.number<=12&&t.number!==7));
  const reds=board.tiles.filter(t=>t.number===6||t.number===8);
  assert.ok(!reds.some((a,i)=>reds.slice(i+1).some(b=>adjacent(a,b))));
  const available=new Set(oceanEdges(board).map(e=>e.id)),used=new Set<string>();
  for(const p of board.ports){assert.ok(available.has(p.edge),"harbors never face landlocked lagoon water");const e=board.edges.find(e=>e.id===p.edge)!;assert.ok(!used.has(e.a)&&!used.has(e.b));used.add(e.a);used.add(e.b);}
  for(const r of RESOURCES)assert.ok(board.ports.some(p=>p.kind===r));
  for(const v of board.vertices)assert.ok(v.x>=88-.01&&v.y>=88-.01&&v.x<=board.width-88+.01&&v.y<=board.height-88+.01,"fit padding includes harbors");
  assert.ok(board.width/board.height<2.7&&board.height/board.width<2.7,"silhouette remains readable when fit to screen");
  const sorted=[...board.tiles].sort((a,b)=>a.x-b.x);
  for(const half of [sorted.slice(0,Math.floor(profile.tiles/2)),sorted.slice(Math.floor(profile.tiles/2))])for(const r of RESOURCES)assert.ok(half.some(t=>t.terrain===r),"both halves have each resource");
  generated++;
 }
 // Official-style spiral and unrestricted shuffle remain distinct selectable alternatives.
 for(const style of ["classic","wild"] as const)assert.equal(createBoard(size,"STYLE",style,shape).tiles.length,profile.tiles);
 const players=profile.players,s=createRoom("SETUP-"+size+"-"+shape,"Owner","p0","t0",validateSettings({mapSize:size,mapShape:shape,maxPlayers:players}));
 for(let n=1;n<players;n++)s.players.push(createPlayer("p"+n,"t"+n,"Crew "+n,n));
 applyAction(s,"p0","start",{});
 assert.equal(s.devDeck.length,scaledProgressDeck(players).length);
 for(const r of RESOURCES)assert.equal(s.bank[r],resourceSupply(players));
 while(s.stage==="setup"){
  const actor=s.players[s.turnIndex].id,legal=legalSettlementVertices(s,actor,true);assert.ok(legal.length);
  applyAction(s,actor,"buildSettlement",{vertex:s.setupIndex%2?legal.at(-1):legal[0]});
  applyAction(s,actor,"buildRoad",{edge:legalRoadEdges(s,actor)[0]});starts++;
 }
 assert.equal(s.buildings.length,players*2);assert.equal(s.stage,"roll");
 console.log(size+"/"+shape+": balanced layouts and "+players+"-player founding passed");
}
assert.equal(recommendMap(3),"compact");assert.equal(recommendMap(4),"standard");assert.equal(recommendMap(5),"expanded");assert.equal(recommendMap(6),"large");assert.equal(recommendMap(7),"vast");assert.equal(recommendMap(8),"grand");
assert.deepEqual([3,4,5,6,7,8].map(resourceSupply),[19,19,24,24,29,29]);
const first=createBoard("grand","CACHE","balanced","lagoon"),copy=structuredClone(first);
first.tiles[0].number=999;first.vertices[0].x=-1;first.ports.pop();
assert.deepEqual(createBoard("grand","CACHE","balanced","lagoon"),copy,"caller cannot corrupt cached maps");
assert.notDeepEqual(createBoard("grand","OTHER","balanced","lagoon").tiles,copy.tiles,"new rooms get new terrain and tokens");
// Existing persisted games keep their board; map generation changes only future games.
const saved=createRoom("SAVED1","Owner","p0","t0",validateSettings({}));saved.board=copy;saved.status="playing";saved.stage="action";
const oldBoard=structuredClone(saved.board);applyAction(saved,"p0","chat",{text:"hello"});assert.deepEqual(saved.board,oldBoard);
console.log("Map overhaul checks passed: "+generated+" balanced maps, 72 alternative-style maps, 36 complete founding rounds, "+starts+" legal free placements, supply scaling, deterministic seeds, and cache/save isolation.");
