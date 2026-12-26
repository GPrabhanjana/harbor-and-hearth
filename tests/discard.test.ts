import assert from "node:assert/strict";
import { applyAction, createBoard, createPlayer, createRoom, heartbeat, publicState, resolveSeven, RESOURCES, validateSettings, type GameState } from "../lib/game.ts";

function fixture() {
  const state = createRoom("SEVEN1","Maya","p1","secret-1",validateSettings({maxPlayers:3}));
  state.players.push(createPlayer("p2","secret-2","Ravi",1), createPlayer("p3","secret-3","Nora",2));
  state.board = createBoard("standard","discard-board");
  state.status = "playing"; state.stage = "roll";
  state.robberTile = state.board.tiles.find(t=>t.terrain==="desert")!.id;
  state.players[0].resources.lumber = 8;
  state.players[1].resources.lumber = 9;
  state.players[2].resources.grain = 7;
  state.bank.lumber -= 17; state.bank.grain -= 7;
  state.players[2].devCards = ["knight","plenty","monopoly"];
  return state;
}
function total(state:GameState) {return RESOURCES.map(r=>state.bank[r]+state.players.reduce((n,p)=>n+p.resources[r],0));}
function rollSeven(state:GameState) {
  const random=Math.random; let call=0;
  try {Math.random=()=>call++%2===0?0:0.999; applyAction(state,"p1","roll",{});}
  finally {Math.random=random;}
}
const game=fixture(),before=total(game);
rollSeven(game);
assert.deepEqual(game.dice,[1,6]);
assert.deepEqual(game.pendingDiscards,{p1:4,p2:4},"8 and 9 each discard four; 7 resources plus progress cards are safe");
assert.equal(game.mustMoveRobber,true);
const tile=game.board!.tiles.find(t=>t.id!==game.robberTile)!.id;
for(const action of ["moveRobber","roll","endTurn","buildRoad","bankTrade","offerTrade","playDev"]) {
  assert.throws(()=>applyAction(structuredClone(game),"p1",action,{tile}),/discard/i,action+" waits for all discards");
}
for(const cards of [{lumber:3},{lumber:5},{lumber:-4},{lumber:4.5},{lumber:"4"},{brick:4},{lumber:NaN},{lumber:Infinity},{lumber:4,unknown:1},[4]]) {
  const copy=structuredClone(game),oldResources=structuredClone(copy.players.map(p=>p.resources)),oldBank={...copy.bank};
  assert.throws(()=>applyAction(copy,"p1","discard",{cards}),/discard/i,"invalid selection rejected");
  assert.deepEqual(copy.players.map(p=>p.resources),oldResources,"failed discard is atomic");
  assert.deepEqual(copy.bank,oldBank);
  assert.equal(copy.resourceEvents?.length || 0,0,"rejected discard has no animation event");
}
applyAction(game,"p2","discard",{cards:{lumber:4}});
assert.equal(game.players[1].resources.lumber,5,"out-of-turn player can discard");
assert.deepEqual(game.pendingDiscards,{p1:4});
assert.throws(()=>applyAction(game,"p2","discard",{cards:{lumber:4}}),/do not need/i,"duplicate discard rejected");
assert.throws(()=>applyAction(game,"p3","discard",{cards:{grain:3}}),/do not need/i,"exempt player cannot discard");
assert.throws(()=>applyAction(game,"p1","moveRobber",{tile}),/discard/i);
applyAction(game,"p1","discard",{cards:{lumber:4}});
assert.deepEqual(game.pendingDiscards,{});
assert.deepEqual(total(game),before,"discard returns cards to supply");
applyAction(game,"p1","moveRobber",{tile});
assert.equal(game.mustMoveRobber,false);
assert.equal(game.resourceEvents?.length,2,"each successful discard emits exactly one feedback event");
const view=publicState(game,"p1",4);
assert.ok(view.resourceEvents?.every(e=>e.playerId==="p1"),"private resource events never reveal another player's cards");
assert.equal(view.resourceEvents?.[0].changes.lumber,-4);
assert.equal(publicState(game,"p3",4).resourceEvents?.length,0);

const huge=fixture(); huge.players[0].resources.lumber=18; huge.players[1].resources.lumber=0;
resolveSeven(huge); applyAction(huge,"p1","discard",{cards:{lumber:9}});
assert.equal(huge.players[0].resources.lumber,9);
assert.deepEqual(huge.pendingDiscards,{},"no repeated discard if the remainder still exceeds 7");
const knight=fixture();knight.stage="action";knight.players[0].devCards=["knight"];
applyAction(knight,"p1","playDev",{card:"knight"});
assert.equal(knight.mustMoveRobber,true);
assert.equal(Object.keys(knight.pendingDiscards || {}).length,0,"knights do not cause discards");

const departed=fixture();rollSeven(departed);
applyAction(departed,"p2","leave",{});
assert.equal(departed.pendingDiscards?.p2,undefined,"leaving player cannot block discard phase");
assert.equal(departed.players[1].resources.lumber,5);
assert.equal(departed.resourceEvents?.filter(e=>e.playerId==="p2").length,1,"automatic discard emits once");
assert.deepEqual(total(departed),before);
const disconnected=fixture();rollSeven(disconnected);
disconnected.players[1].lastSeen=Date.now()-91000;
assert.equal(heartbeat(disconnected,"p1"),true);
assert.equal(disconnected.pendingDiscards?.p2,undefined,"disconnected player automatically discards after heartbeat timeout");
assert.deepEqual(total(disconnected),before);

const trade=fixture();trade.stage="action";
applyAction(trade,"p1","bankTrade",{give:"lumber",receive:"brick"});
const event=publicState(trade,"p1",2).resourceEvents!.at(-1)!;
assert.equal(event.changes.lumber,-4); assert.equal(event.changes.brick,1);
assert.equal(publicState(trade,"p2",2).resourceEvents!.length,0,"harbor feedback is private");
assert.deepEqual(total(trade),before);

for(const size of ["compact","standard","grand"] as const) for(const shape of ["classic","lagoon","crescent"] as const) {
  const board=createBoard(size,"ports-"+shape,"balanced",shape),used=new Set<string>();
  assert.equal(board.ports.length,size==="compact"?9:size==="standard"?10:17,size+" "+shape+" harbor count");
  for(const port of board.ports) {
    const e=board.edges.find(e=>e.id===port.edge)!;
    assert.equal(board.tiles.filter(t=>t.vertices.includes(e.a)&&t.vertices.includes(e.b)).length,1,"harbor faces exactly one land tile");
    assert.ok(!used.has(e.a)&&!used.has(e.b),"harbors have distinct access nodes");
    used.add(e.a);used.add(e.b);
  }
}
console.log("Discard and feedback checks passed: threshold, rounding, exact selection, atomic rejection, multiplayer sequencing, disconnect recovery, card conservation, private events, and all harbor layouts.");

const progress=fixture();progress.stage="action";progress.devDeck=["knight"];
progress.players[0].resources.grain=1;progress.players[0].resources.wool=1;progress.players[0].resources.ore=1;
applyAction(progress,"p1","buyDev",{});
assert.equal(progress.resourceEvents!.at(-1)!.progress,1,"progress purchase animates the card gained");
assert.equal(progress.resourceEvents!.at(-1)!.changes.grain,-1);
assert.throws(()=>applyAction(progress,"p1","playDev",{card:"knight"}),/next turn/i);
applyAction(progress,"p1","endTurn",{});
progress.turnIndex=0; // Advance to this seat's next turn without rolling unrelated fixtures.
applyAction(progress,"p1","playDev",{card:"knight"});
assert.equal(progress.resourceEvents!.at(-1)!.progress,-1,"playing a progress card animates its removal");
assert.equal(publicState(progress,"p2",3).resourceEvents!.length,0,"progress feedback stays private");

const theft=fixture();theft.stage="action";theft.mustMoveRobber=true;
const victimTile=theft.board!.tiles.find(t=>t.id!==theft.robberTile)!;
theft.buildings=[{vertex:victimTile.vertices[0],owner:"p2",kind:"settlement"}];
applyAction(theft,"p1","moveRobber",{tile:victimTile.id,victim:"p2"});
assert.equal(publicState(theft,"p1",2).resourceEvents!.at(-1)!.changes.lumber,1,"recipient sees a gained card");
assert.equal(publicState(theft,"p2",2).resourceEvents!.at(-1)!.changes.lumber,-1,"victim sees a lost card");
assert.equal(publicState(theft,"p3",2).resourceEvents!.length,0,"bystanders never learn the stolen resource");
assert.deepEqual(total(theft),before,"theft conserves cards");

console.log("Progress-card and involuntary-resource feedback checks passed.");
