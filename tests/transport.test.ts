import assert from "node:assert/strict";
import {RoomClient} from "../lib/room-client.ts";
import type {RoomReply,RoomRequest} from "../lib/room-host.ts";
import {createRoom,createPlayer,publicState,validateSettings} from "../lib/game.ts";
const game=createRoom("NET123","A","a","ta",validateSettings({}));game.players.push(createPlayer("b","tb","B",1));
const state=(revision:number)=>publicState(game,"a",revision);
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return{promise,resolve};}
function harness(send:(request:RoomRequest)=>Promise<RoomReply>){
 const states:number[]=[],connections:string[]=[],errors:string[]=[],busy:boolean[]=[];
 const c=new RoomClient({code:"NET123",token:"ta",playerId:"a"},state(1),{state:s=>states.push(s.revision),connection:s=>connections.push(s),error:e=>errors.push(e),busy:b=>busy.push(b)},send);
 c.status("connected");return{c,states,connections,errors,busy};
}
const json=(body:unknown,status=200):RoomReply=>({status,body});
// Old read arrives after authoritative move: never rewind.
const oldRead=deferred<RoomReply>(),mutation=deferred<RoomReply>();let posts=0;
let h=harness(async request=>request.action?(posts++,mutation.promise):oldRead.promise);
const reading=h.c.synchronize(),acting=h.c.action("chat",{text:"once"});
assert.equal(await h.c.action("chat",{text:"twice"}),false,"double click is synchronously locked");
mutation.resolve(json(state(3)));assert.equal(await acting,true);
oldRead.resolve(json(state(2)));await reading;
assert.equal(h.c.state!.revision,3);assert.equal(posts,1);assert.deepEqual(h.states,[3]);
// An acknowledgement can be lost after commit. Recovery must reuse identical envelope.
const bodies:string[]=[];let attempt=0;
h=harness(async request=>{bodies.push(JSON.stringify(request.action));if(attempt++===0)throw new Error("lost acknowledgement");return json(state(2));});
assert.equal(await h.c.action("bankTrade",{give:"lumber",receive:"ore"}),false);
assert.equal(h.c.connection,"reconnecting");assert.ok(h.c.pending);
assert.equal(await h.c.action("endTurn"),false);
await h.c.synchronize();assert.equal(h.c.pending,null);assert.equal(h.c.connection,"connected");
assert.equal(bodies[0],bodies[1],"retry payload, request ID and revision remain identical");
assert.equal(h.errors.at(-1),"");
// Rejected stale action merges fresh state, releases action lock and does not auto-rebase intent.
h=harness(async()=>json({error:"The table changed",state:state(8)},409));
assert.equal(await h.c.action("endTurn"),false);assert.equal(h.c.state!.revision,8);assert.equal(h.c.pending,null);assert.equal(h.c.locked,false);
assert.equal(h.errors.at(-1),"The table changed");
// In-flight results cannot leak into a different session.
const late=deferred<RoomReply>();h=harness(async()=>late.promise);
const pending=h.c.synchronize();h.c.stop();late.resolve(json(state(9)));await pending;assert.deepEqual(h.states,[]);
h=harness(async()=>json({...state(9),code:"OTHER1"}));await h.c.synchronize();
assert.equal(h.c.state!.revision,1);assert.equal(h.c.connection,"reconnecting");
h=harness(async()=>json({error:"Seat expired"},401));await h.c.synchronize();
assert.equal(h.c.connection,"reconnecting");assert.equal(h.errors.at(-1),"Seat expired");
// A removed seat or deleted room is reported as over, once, whether it is found by polling or by a move.
for(const [status,expected] of [[401,"Removed by the owner"],[409,undefined],[429,undefined],[500,undefined]] as const)for(const move of [false,true]){
 h=harness(async()=>json({error:"Removed by the owner"},status));const ended:string[]=[];h.c.observer.ended=message=>ended.push(message);
 if(move)assert.equal(await h.c.action("chat",{text:"hi"}),false);else await h.c.synchronize();
 assert.deepEqual(ended,expected?[expected]:[]);assert.equal(!!h.c.pending,move&&status===500,"Only a server fault keeps the move for a retry");
}
// News of a change is fetched at once, never lost while busy, and never repeated without need.
let latest=1,reads=0;const held=deferred<void>();
h=harness(async()=>{reads++;if(reads===1)await held.promise;return json(state(latest));});
latest=2;h.c.notify(2);latest=4;h.c.notify(4);held.resolve();
await new Promise(r=>setTimeout(r,5));latest=4;
assert.equal(h.c.state!.revision,4);const settled=reads;h.c.notify(4);h.c.notify(3);assert.equal(reads,settled);
h=harness(async()=>{reads++;throw new Error("The host isn't answering");});reads=0;h.c.notify(9);await new Promise(r=>setTimeout(r,20));
assert.equal(reads,1,"A failed catch-up waits for the next check instead of looping");assert.equal(h.c.connection,"reconnecting");
console.log("Transport checks passed: stale reads, duplicate clicks, lost acknowledgements, safe retries, revision conflicts, session teardown, wrong-room responses, invalid seats, removed seats and instant updates.");
