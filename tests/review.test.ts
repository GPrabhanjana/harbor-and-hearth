import assert from "node:assert/strict";
import {applyAction,advanceExpiredTurn,createBoard,createPlayer,createRoom,publicState,RESOURCES,validateSettings,legalSettlementVertices,legalRoadEdges,heartbeat,type GameState} from "../lib/game.ts";
import {applyRoomRequest,RoomError} from "../lib/room-protocol.ts";
function fixture(){
 const s=createRoom("AUDIT1","A","a","ta",validateSettings({maxPlayers:3}));
 s.players.push(createPlayer("b","tb","B",1),createPlayer("c","tc","C",2));
 s.board=createBoard("standard","audit");s.status="playing";s.stage="action";s.robberTile=s.board.tiles.find(t=>t.terrain==="desert")!.id;
 for(const p of s.players)for(const r of RESOURCES){p.resources[r]=3;s.bank[r]-=3;}
 return s;
}
function rejects(s:GameState,actor:string,type:string,data:any,pattern?:RegExp){
 const before=structuredClone(s);assert.throws(()=>applyAction(s,actor,type,data),pattern||/.*/);assert.deepEqual(s,before,"Rejected "+type+" must be entirely atomic");
}
function roll(s:GameState,n:number){
 const random=Math.random;let i=0;const a=Math.min(6,n-1),b=n-a;
 try{Math.random=()=>((i++%2===0?a:b)-1+.2)/6;s.stage="roll";applyAction(s,"a","roll",{});}finally{Math.random=random;}
}
for(const data of [{give:{lumber:-1},receive:{ore:1}},{give:{lumber:1.5},receive:{ore:1}},{give:{lumber:"1"},receive:{ore:1}},{give:{wood:1},receive:{ore:1}},{give:[1],receive:{ore:1}},{give:{lumber:4},receive:{ore:1}}])rejects(fixture(),"a","offerTrade",data);
let s=fixture();s.players[0].settlementsLeft=0;
rejects(s,"a","buildSettlement",{vertex:s.board!.vertices[0].id});
s.players[0].devCards=["plenty","monopoly"];s.bank.grain=0;
rejects(s,"a","playDev",{card:"plenty",a:"grain",b:"grain"},/supply/i);
rejects(s,"a","playDev",{card:"plenty",a:"grain",b:"invalid"});
rejects(s,"a","playDev",{card:"monopoly",resource:"invalid"});
s=fixture();s.devDeck=["knight"];applyAction(s,"a","buyDev",{});
rejects(s,"a","playDev",{card:"knight"},/next turn/i);
s.players[0].devCards.push("knight");applyAction(s,"a","playDev",{card:"knight"});
assert.equal(s.players[0].devCards.length,1,"old copy may be played while new copy remains");
assert.equal(s.players[0].newDevCards!.length,1);
s=fixture();s.stage="roll";s.players[0].devCards=["knight"];applyAction(s,"a","playDev",{card:"knight"});
rejects(s,"a","roll",{},/progress/i);applyAction(s,"a","moveRobber",{tile:s.board!.tiles.find(t=>t.id!==s.robberTile)!.id});roll(s,4);
assert.equal(s.stage,"action");
s=fixture();s.players[0].victoryCards=2;s.players[0].devCards=["monopoly"];s.processedActions=[{id:"secret-request",actor:"a",payload:"private",token:"private-token"}];
const hidden=publicState(s,"b",8),own=publicState(s,"a",8);
assert.equal(hidden.players[0].devCardCount,3);assert.equal(hidden.players[0].victoryCards,0);assert.equal(own.players[0].victoryCards,2);
assert.ok(!JSON.stringify(hidden).includes("private-token"));assert.ok(!("processedActions" in hidden));
assert.notDeepEqual(createRoom("SAME42","A","a","ta",validateSettings({})).devDeck,createRoom("SAME42","A","a","ta",validateSettings({})).devDeck,"room code cannot predict deck");
// Shortage: multiple entitled seats get none; sole entitled seat gets available supply.
for(const single of [false,true]){
 s=fixture();for(const t of s.board!.tiles)t.number=null;
 const tile=s.board!.tiles.find(t=>t.terrain!=="desert")!;tile.number=4;const r=tile.terrain as typeof RESOURCES[number];s.bank[r]=1;
 s.buildings=[{vertex:tile.vertices[0],owner:"a",kind:"city"},...(!single?[{vertex:tile.vertices[3],owner:"b",kind:"settlement" as const}]:[])];
 const before=s.players.map(p=>p.resources[r]);roll(s,4);
 assert.equal(s.players[0].resources[r]-before[0],single?1:0);
 assert.equal(s.players[1].resources[r]-before[1],0);
}
s=fixture();applyAction(s,"a","offerTrade",{give:{lumber:1},receive:{ore:1}});
applyAction(s,"b","offerTrade",{target:"a",give:{ore:2},receive:{lumber:1}});
applyAction(s,"a","cancelTrade",{offer:s.offers.find(o=>o.from==="a")!.id});assert.deepEqual(s.offers.map(o=>o.from),["b"]);
s.players[0].offeredAt=0;applyAction(s,"a","offerTrade",{give:{lumber:1},receive:{ore:1}});const offer=s.offers.find(o=>o.from==="a")!.id;
applyAction(s,"b","rejectTrade",{offer});rejects(s,"a","acceptTrade",{offer});
applyAction(s,"a","endTurn",{});assert.equal(s.offers.length,0,"all offers expire on turn change");
// Raider choice: no hidden auto-selection when two opponents are eligible.
s=fixture();s.mustMoveRobber=true;const tile=s.board!.tiles.find(t=>t.id!==s.robberTile)!;
s.buildings=[{vertex:tile.vertices[0],owner:"b",kind:"settlement"},{vertex:tile.vertices[3],owner:"c",kind:"settlement"}];
rejects(s,"a","moveRobber",{tile:tile.id},/choose/i);
rejects(s,"a","moveRobber",{tile:tile.id,victim:"a"});
applyAction(s,"a","moveRobber",{tile:tile.id,victim:"c"});assert.equal(s.players[2].resources.lumber+s.players[2].resources.brick+s.players[2].resources.grain+s.players[2].resources.wool+s.players[2].resources.ore,14);
// Awards must meet thresholds; a hidden score cannot win out of turn.
s=fixture();s.players[0].army=2;s.players[0].devCards=["monopoly"];
applyAction(s,"a","playDev",{card:"monopoly",resource:"ore"});assert.equal(s.largestArmyOwner,null);
s=fixture();s.players[1].victoryCards=10;s.players[0].resources.lumber=4;applyAction(s,"a","bankTrade",{give:"lumber",receive:"ore"}); // provide enough below

assert.equal(s.status,"playing");applyAction(s,"a","endTurn",{});assert.equal(s.winnerId,"b");
s=fixture();s.status="lobby";applyAction(s,"a","updateSettings",{maxPlayers:2});assert.equal(s.settings.maxPlayers,8,"Room capacity is always eight");assert.equal(s.players.length,3,"Capacity changes cannot remove players");
applyAction(s,"a","leave",{});assert.equal(s.ownerId,"b");
s=fixture();s.players[0].lastSeen=Date.now()-91000;heartbeat(s,"b");assert.equal(s.ownerId,"b");
// Exactly-once protocol, including loss of acknowledgement.
s=fixture();s.players[0].resources.lumber=8;
assert.equal(applyRoomRequest(s,"a",5,"bankTrade",{give:"lumber",receive:"ore"},"request-00000001",5),true);
const after=structuredClone(s);
assert.equal(applyRoomRequest(s,"a",6,"bankTrade",{give:"lumber",receive:"ore"},"request-00000001",5),false);
assert.deepEqual(s,after);assert.throws(()=>applyRoomRequest(s,"a",6,"bankTrade",{give:"lumber",receive:"brick"},"request-00000001",5),/already used/i);
assert.throws(()=>applyRoomRequest(s,"a",6,"endTurn",{},"request-00000002",5),(e:any)=>e instanceof RoomError&&e.status===409&&e.state?.revision===6);
// Server clock and disconnected recovery never falsify presence.
s=fixture();s.settings.turnTimer=90;s.turnStartedAt=Date.now()-91000;
assert.equal(advanceExpiredTurn(s),true);assert.equal(s.turnIndex,1);
s=fixture();s.players[0].connected=false;s.players[0].lastSeen=Date.now()-100000;s.turnStartedAt=Date.now()-40000;
advanceExpiredTurn(s);assert.equal(s.turnIndex,1);assert.equal(s.players[0].connected,false);
s=fixture();s.settings.turnTimer=90;roll(s,7);s.turnStartedAt=Date.now()-91000;
advanceExpiredTurn(s);assert.equal(Object.keys(s.pendingDiscards||{}).length,0);assert.ok(s.mustMoveRobber);
s=createRoom("CLOCK1","A","a","ta",validateSettings({turnTimer:90}));s.players.push(createPlayer("b","tb","B",1));applyAction(s,"a","start",{});
// Once both have missed a turn the game waits, so each says they are back before the clock places for them again.
for(let i=0;i<4;i++){const p=s.players[s.turnIndex];if(p.away)applyAction(s,p.id,"back",{});p.played=false;s.turnStartedAt=Date.now()-91000;assert.equal(advanceExpiredTurn(s),true);}
assert.equal(s.stage,"roll");assert.equal(s.buildings.length,4);
let maps=0;
for(const size of ["compact","standard","grand"] as const)for(const shape of ["classic","lagoon","crescent"] as const)for(let seed=0;seed<40;seed++){
 const b=createBoard(size,"audit-"+seed,"balanced",shape),reds=b.tiles.filter(t=>t.number===6||t.number===8);
 for(const a of reds)for(const c of reds)if(a!==c)assert.notEqual(Math.max(Math.abs(a.q-c.q),Math.abs(a.r-c.r),Math.abs(a.q+a.r-c.q-c.r)),1,"adjacent red numbers");
 maps++;
}
console.log("System review passed: atomic actions, progress timing/privacy, shortages, trade lifecycle, raider choice, awards, ownership, request replay, server clocks, and "+maps+" balanced boards.");
