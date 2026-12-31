import assert from "node:assert/strict";
import { advanceExpiredTurn, applyAction, createBoard, createPlayer, createRoom, foundingCapacity, legalRoadEdges, legalSettlementVertices, publicState, startGame, validateSettings, type MapSize, type MapShape } from "../lib/game.ts";

function room(size:MapSize,shape:MapShape,count:number,seed="INLAND") {
  const state=createRoom(seed,"Owner","p0","token0",validateSettings({mapSize:size,mapShape:shape,maxPlayers:count}));
  for(let i=1;i<count;i++)state.players.push(createPlayer("p"+i,"token"+i,"Player "+i,i));
  return state;
}
let completed=0, rejected=0, checkedChoices=0;
for(const size of ["compact","standard","grand"] as const) for(const shape of ["classic","lagoon","crescent"] as const) for(const players of [2,4,5,6,8]) {
  const state=room(size,shape,players,size+"-"+shape+"-"+players);
  const capacity=foundingCapacity(createBoard(size,state.code,"balanced",shape));
  if(capacity<players*2) {
    assert.throws(()=>startGame(state,"p0"),/inland starting spots/i);
    assert.equal(state.status,"lobby"); assert.equal(state.board,null,"rejected start leaves lobby intact");
    rejected++;continue;
  }
  startGame(state,"p0");
  while(state.stage==="setup") {
    const actor=state.players[state.turnIndex].id;
    const legal=legalSettlementVertices(state,actor);
    assert.ok(legal.length>0,"setup never strands a later player: "+size+" "+shape+" "+players);
    assert.deepEqual(legalSettlementVertices(publicState(state,actor,1),actor),legal,"UI highlights match authoritative placement");
    assert.ok(legal.every(id=>state.board!.vertices.find(v=>v.id===id)!.tiles.length===3),"only three-land intersections are highlighted");
    const coast=state.board!.vertices.find(v=>v.tiles.length<3)!;
    const oldBuildings=state.buildings.length,oldResources={...state.players[state.turnIndex].resources};
    assert.throws(()=>applyAction(state,actor,"buildSettlement",{vertex:coast.id}),/inland/i,"both free placement rounds reject the coast");
    assert.equal(state.buildings.length,oldBuildings);
    assert.deepEqual(state.players[state.turnIndex].resources,oldResources);
    const next=state.setupIndex%2?legal.at(-1)!:legal[0];
    assert.ok(foundingCapacity(state.board!,[...state.buildings.map(b=>b.vertex),next])>=state.setupOrder.length-state.setupIndex-1);
    applyAction(state,actor,"buildSettlement",{vertex:next});
    const road=legalRoadEdges(state,actor)[0];
    assert.ok(road,"every free inland settlement can place its opening road");
    applyAction(state,actor,"buildRoad",{edge:road});checkedChoices++;
  }
  assert.equal(state.stage,"roll");
  assert.equal(state.buildings.length,players*2);
  assert.ok(state.buildings.every(b=>state.board!.vertices.find(v=>v.id===b.vertex)!.tiles.length===3));
  completed++;
}
// Coastal starts: off unless the owner turns it on, and then the sea and harbors are open from the first settlement.
assert.equal(validateSettings({}).coastalStarts,false,"coastal starts are off by default");
assert.equal(validateSettings({coastalStarts:true}).coastalStarts,true);
let coastalGames=0;
for(const [size,shape,players] of [["compact","classic",2],["compact","lagoon",8],["compact","crescent",6],["grand","lagoon",8]] as const) {
  const state=room(size,shape,players,"COAST-"+size+shape);
  applyAction(state,"p0","updateSettings",{coastalStarts:true});
  assert.throws(()=>applyAction(state,"p1","updateSettings",{coastalStarts:false}),/owner/i);
  const all=foundingCapacity(createBoard(size,state.code,"balanced",shape),[],true);
  assert.ok(all>foundingCapacity(createBoard(size,state.code,"balanced",shape)),"the coast adds starting spots");
  startGame(state,"p0");
  while(state.stage==="setup") {
    const actor=state.players[state.turnIndex].id,legal=legalSettlementVertices(state,actor);
    assert.deepEqual(legalSettlementVertices(publicState(state,actor,1),actor),legal,"the page highlights the same spots");
    const coast=legal.filter(id=>state.board!.vertices.find(v=>v.id===id)!.tiles.length<3);
    if(!state.buildings.length)assert.ok(state.board!.ports.some(port=>coast.includes(state.board!.edges.find(e=>e.id===port.edge)!.a)),"harbor corners are open");
    applyAction(state,actor,"buildSettlement",{vertex:coast[0]||legal[0]});
    applyAction(state,actor,"buildRoad",{edge:legalRoadEdges(state,actor)[0]});
  }
  assert.equal(state.buildings.length,players*2,"everyone gets both settlements");
  assert.ok(state.buildings.some(b=>state.board!.vertices.find(v=>v.id===b.vertex)!.tiles.length<3));
  coastalGames++;
}
// When the clock places a settlement for someone, it still goes inland.
const late=room("standard","classic",2,"LATE");
applyAction(late,"p0","updateSettings",{coastalStarts:true});startGame(late,"p0");
assert.ok(advanceExpiredTurn(late,late.turnStartedAt+late.settings.turnTimer*1000+1));
assert.equal(late.board!.vertices.find(v=>v.id===late.buildings[0].vertex)!.tiles.length,3);
const paid=room("standard","classic",2);
startGame(paid,"p0");paid.turnIndex=0;paid.stage="action";
paid.players[0].resources={lumber:10,brick:10,grain:10,wool:10,ore:10};
const port=paid.board!.ports.find(p=>p.kind==="any")!,edge=paid.board!.edges.find(e=>e.id===port.edge)!;
paid.roads=[{edge:edge.id,owner:"p0"}];
assert.ok(!legalSettlementVertices(paid,"p0",true).includes(edge.a),"harbor corners excluded from free settlement highlights");
assert.ok(legalSettlementVertices(paid,"p0",false).includes(edge.a),"harbor corners available for paid settlement");
applyAction(paid,"p0","buildSettlement",{vertex:edge.a});
assert.equal(paid.players[0].resources.lumber,9,"coastal settlement still costs resources");
applyAction(paid,"p0","bankTrade",{give:"lumber",receive:"ore"});
assert.equal(paid.players[0].resources.lumber,6,"later coastal settlement unlocks 3:1 harbor");
console.log(`Inland setup checks passed: ${completed} completed games, ${rejected} unplayable configurations blocked, ${checkedChoices} free placements checked, ${coastalGames} rounds with coastal starts, and paid harbor settlement/trading preserved.`);

