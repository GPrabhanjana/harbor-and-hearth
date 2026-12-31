import assert from "node:assert/strict";
import {advanceExpiredTurn,applyAction,AWAY_SECONDS,createPlayer,createRoom,heartbeat,legalSettlementVertices,publicState,RESOURCES,resolveSeven,turnSeconds,validateSettings,type GameState} from "../lib/game.ts";
import {applyRoomRequest} from "../lib/room-protocol.ts";

const TURN=90;
/** Three players past the opening round, Ann first to roll. Nobody has buildings, so a roll gives nothing by itself. */
function fixture(count=3):GameState{
  const s=createRoom("AWAY22","Ann","a","ta",validateSettings({turnTimer:TURN}));
  ["b","c","d"].slice(0,count-1).forEach((id,i)=>s.players.push(createPlayer(id,"t"+id,["Ben","Cy","Dee"][i],i+1)));
  applyAction(s,"a","start",{});
  s.stage="roll";s.turnIndex=0;s.buildings=[];s.roads=[];s.turnStartedAt=Date.now();
  return s;
}
const seat=(s:GameState,id:string)=>s.players.find(p=>p.id===id)!;
const wait=(s:GameState,seconds:number)=>{s.turnStartedAt=Date.now()-seconds*1000-50;for(const p of s.players)p.lastSeen=Date.now();return advanceExpiredTurn(s);};
const dice=(total:number,run:()=>void)=>{const real=Math.random,first=Math.min(6,total-1),rolls=[first,total-first];let n=0;Math.random=()=>n<2?(rolls[n++]-1)/6+.01:real();try{run();}finally{Math.random=real;}};
/** Plays a full turn for whoever is active, unless it is `idle`, who lets the clock run out. */
function round(s:GameState,idle:string){
  for(let i=0;i<s.players.length;i++){
    const id=s.players[s.turnIndex].id;
    if(id===idle)dice(5,()=>assert.ok(wait(s,seat(s,id).away?AWAY_SECONDS:TURN)));
    else{dice(5,()=>applyAction(s,id,"roll",{}));applyAction(s,id,"endTurn",{});}
  }
}

// Two missed turns keep the full clock and the automatic turn. From the third on the player is away.
let s=fixture();
round(s,"b");assert.equal(seat(s,"b").away,undefined);assert.equal(seat(s,"b").missed,1);
applyAction(s,"a","roll",{});s.pendingDiscards={};s.mustMoveRobber=false;applyAction(s,"a","endTurn",{});
assert.equal(turnSeconds(s),TURN,"the second turn still has the whole clock");
assert.equal(wait(s,TURN-5),false);assert.equal(seat(s,"b").away,undefined);
dice(5,()=>assert.ok(wait(s,TURN)));
assert.equal(seat(s,"b").away,true);assert.match(s.log.at(-1)!.text,/Ben is away/);
dice(5,()=>applyAction(s,"c","roll",{}));applyAction(s,"c","endTurn",{});
dice(5,()=>applyAction(s,"a","roll",{}));applyAction(s,"a","endTurn",{});
assert.equal(turnSeconds(s),10,"an away player has ten seconds");
assert.equal(wait(s,8),false,"and gets all of them");
dice(5,()=>assert.ok(wait(s,10)));
assert.equal(s.players[s.turnIndex].id,"c","then the turn passes");assert.equal(seat(s,"b").away,true,"and they stay away");
assert.equal(turnSeconds(s),TURN,"nobody else's clock changes");

// A play inside the ten seconds brings them back, with a normal clock for the rest of the turn.
dice(5,()=>applyAction(s,"c","roll",{}));applyAction(s,"c","endTurn",{});dice(5,()=>applyAction(s,"a","roll",{}));applyAction(s,"a","endTurn",{});
dice(5,()=>applyAction(s,"b","roll",{}));
assert.equal(seat(s,"b").away,false);assert.equal(seat(s,"b").missed,0);assert.equal(turnSeconds(s),TURN);assert(s.log.some(l=>l.text==="Ben is back."));
assert.equal(wait(s,30),false);
// Rolling and then letting the clock run out is slow, not absent.
assert.ok(wait(s,TURN));assert.equal(seat(s,"b").missed,0);
// Missed turns only count in a row.
s=fixture();round(s,"b");round(s,"nobody");round(s,"b");assert.equal(seat(s,"b").away,undefined);round(s,"b");assert.equal(seat(s,"b").away,true);

// "I'm back" works at any time, also when the table changed meanwhile. Chatting does not count as a play.
applyAction(s,"b","chat",{text:"brb"});assert.equal(seat(s,"b").away,true);
s.positionSince=9;assert.equal(applyRoomRequest(s,"b",9,"back",{},"request-back-0001",3),true);
assert.equal(seat(s,"b").away,false);
applyAction(s,"b","back",{});assert.equal(s.log.filter(l=>l.text==="Ben is back.").length,1,"pressing it twice changes nothing");
assert.throws(()=>applyAction(s,"stranger","back",{}));
// Only a move the rules allow counts.
seat(s,"b").away=true;assert.throws(()=>applyAction(s,"b","endTurn",{}));assert.equal(seat(s,"b").away,true);

// While away: nothing new is collected, the bank keeps it, and cards and pieces stay.
s=fixture();
const tile=s.board!.tiles.find(t=>t.number===5&&t.id!==s.robberTile)!,resource=tile.terrain as typeof RESOURCES[number];
s.buildings=[{vertex:tile.vertices[0],owner:"b",kind:"city"},{vertex:tile.vertices[2],owner:"c",kind:"settlement"}];
seat(s,"b").away=true;seat(s,"b").resources.ore=3;const bank=s.bank[resource];
const only=(run:()=>void)=>{const numbers=s.board!.tiles.map(t=>t.number);s.board!.tiles.forEach(t=>{if(t.id!==tile.id&&t.number===5)t.number=4;});run();s.board!.tiles.forEach((t,i)=>t.number=numbers[i]);};
only(()=>dice(5,()=>applyAction(s,"a","roll",{})));
assert.equal(seat(s,"c").resources[resource],1);assert.equal(s.bank[resource],bank-1,"the away city took nothing");
assert.equal(seat(s,"b").resources.ore,3);assert.equal(s.buildings.length,2);
applyAction(s,"b","back",{});applyAction(s,"a","endTurn",{});only(()=>dice(5,()=>applyAction(s,"b","roll",{})));
assert.equal(seat(s,"c").resources[resource],2);assert.ok(seat(s,"b").resources[resource]>=2,"back at the table, they collect again");

// A seven does not wait for them, but still waits for the others with the usual clock.
s=fixture();s.stage="action";seat(s,"b").away=true;
for(const id of ["b","c"])for(const r of RESOURCES)seat(s,id).resources[r]=2;
resolveSeven(s);
assert.deepEqual(Object.keys(s.pendingDiscards!),["c"]);assert.equal(RESOURCES.reduce((n,r)=>n+seat(s,"b").resources[r],0),5);
s.turnIndex=1;assert.equal(turnSeconds(s),TURN,"others keep their full time to discard on an away player's turn");
assert.equal(wait(s,20),false);
applyAction(s,"c","discard",{cards:{lumber:1,brick:1,grain:1,wool:1,ore:1}});
assert.equal(turnSeconds(s),10);assert.ok(wait(s,10));assert.equal(s.mustMoveRobber,false);assert.equal(s.players[s.turnIndex].id,"c");

// Everyone away: the game waits instead of playing itself, and starts a fresh clock for whoever returns.
s=fixture(2);for(let i=0;i<4;i++)dice(5,()=>assert.ok(wait(s,TURN)));
assert(s.players.every(p=>p.away));assert.equal(turnSeconds(s),0);const log=s.log.length;
assert.equal(wait(s,3600),false);assert.equal(heartbeat(s,"a")&&s.log.length!==log,false,"nothing happens while nobody plays");
applyAction(s,s.players[s.turnIndex].id,"back",{});assert.ok(Date.now()-s.turnStartedAt<1000);assert.equal(wait(s,30),false);

// Someone who closed the page misses turns the same way.
s=fixture();for(let i=0;i<2;i++){round(s,"nobody");}
for(let i=0;i<2;i++){while(s.players[s.turnIndex].id!=="b"){const id=s.players[s.turnIndex].id;dice(5,()=>applyAction(s,id,"roll",{}));applyAction(s,id,"endTurn",{});}
  const b=seat(s,"b");b.connected=false;b.lastSeen=Date.now()-100_000;s.turnStartedAt=Date.now()-31_000;dice(5,()=>assert.ok(advanceExpiredTurn(s)));}
assert.equal(seat(s,"b").away,true);assert.equal(seat(s,"b").connected,false,"playing for them does not make them look connected");

// Opening round: turn order is Ann, Ben, Ben, Ann. A half-finished placement is not a missed turn.
s=createRoom("OPEN22","Ann","a","ta",validateSettings({turnTimer:TURN}));s.players.push(createPlayer("b","tb","Ben",1));applyAction(s,"a","start",{});
const order=s.setupOrder;assert.equal(order[1],order[2]);
wait(s,TURN);const twice=order[1];applyAction(s,twice,"buildSettlement",{vertex:legalSettlementVertices(s,twice)[0]});
wait(s,TURN);assert.equal(seat(s,twice).missed,0,"they had started this turn");
wait(s,TURN);assert.equal(seat(s,twice).missed,1);wait(s,TURN);assert.equal(seat(s,order[0]).away,true);assert.equal(s.stage,"roll");assert.equal(s.buildings.length,4);

// Others see who is away, not who is close to it.
const view=publicState(s,twice,1).players[0];assert(!("missed" in view)&&!("played" in view)&&"away" in publicState(s,twice,1).players.find(p=>p.id===order[0])!);
console.log("Away checks passed: two missed turns, ten seconds after that, and any play brings a player back.");
