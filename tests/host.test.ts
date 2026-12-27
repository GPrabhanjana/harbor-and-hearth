import assert from "node:assert/strict";
import {legalRoadEdges,legalSettlementVertices,type GameState,type PublicState} from "../lib/game.ts";
import {newToken,randomCode,RoomHost,type RoomReply} from "../lib/room-host.ts";

let clock=Date.now();Date.now=()=>clock;
const wait=(ms:number)=>{clock+=ms;};
class Refused extends Error {status:number;state?:PublicState;constructor(reply:RoomReply){const body=reply.body as {error:string;state?:PublicState};super(body.error);this.status=reply.status;this.state=body.state;}}
const hosts=new Map<string,RoomHost>();
type Seat={code:string;token:string;playerId:string};
// Replies cross the network as text, so nothing here may depend on sharing objects with the host.
const ask=async(code:string,request:object)=>{const reply=JSON.parse(JSON.stringify(hosts.get(code)!.handle(JSON.parse(JSON.stringify(request))))) as RoomReply;if(reply.status!==200)throw new Refused(reply);return reply.body;};
const view=async(seat:Seat)=>await ask(seat.code,{token:seat.token}) as PublicState;
const send=async(seat:Seat,type:string,data:unknown,revision:number,requestId:string=crypto.randomUUID())=>await ask(seat.code,{token:seat.token,action:{type,data,requestId,expectedRevision:revision}}) as PublicState;
const act=async(seat:Seat,type:string,data:unknown={})=>send(seat,type,data,(await view(seat)).revision);
const joinRoom=async(code:string,name:string,token=newToken())=>({...await ask(code,{token,join:{name}}) as {playerId:string;state:PublicState},code,token});
const status=(code:number,message?:RegExp)=>(error:unknown)=>error instanceof Refused&&error.status===code&&(!message||message.test(error.message));
const stored=(code:string)=>{const {room}=hosts.get(code)!;return {state_json:JSON.stringify(room.state),revision:room.revision};};
const tamper=(code:string,change:(state:GameState)=>void)=>change(hosts.get(code)!.room.state);
const roll=async(seat:Seat,dice:[number,number],revision:number)=>{const random=Math.random;let i=0;Math.random=()=>(dice[i++%2]-0.5)/6;try{return await send(seat,"roll",{},revision);}finally{Math.random=random;}};
async function table(players:number,settings:object){
 const host=RoomHost.create(randomCode(),"Host",settings);hosts.set(host.code,host);
 const seats:Seat[]=[{code:host.code,token:host.hostToken,playerId:host.room.hostId}];
 for(let i=1;i<players;i++)seats.push(await joinRoom(host.code,"Guest "+i));
 return seats;
}
async function found(seats:Seat[]){
 let state:PublicState=await act(seats[0],"start");
 const turn=()=>seats.find(seat=>seat.playerId===state.players[state.turnIndex].id)!;
 while(state.stage==="setup"){
  const seat=turn();
  state=await act(seat,"buildSettlement",{vertex:legalSettlementVertices(state,seat.playerId,true)[0]});
  state=await act(seat,"buildRoad",{edge:legalRoadEdges(state,seat.playerId)[0]});
 }
 return turn();
}

// --- A valid move is accepted however long the player looked at the table, and whatever others did meanwhile.
const seats=await table(8,{mapSize:"grand",discardLimit:7}),active=await found(seats),others=seats.filter(seat=>seat!==active);
let seen=(await view(active)).revision;
for(let i=0;i<4;i++){wait(16_000);for(const seat of others)await view(seat);}
await send(others[0],"chat",{text:"Take your time"},seen);
assert.ok((await view(others[1])).revision>=seen+8,"Check-ins and chat still move the stored revision");
let state=await roll(active,[2,3],seen);
assert.equal(state.stage,"action","Other players' check-ins and chat never refuse a move");
assert.ok(state.log.some(item=>item.text==="Take your time"),"and nothing they did is lost");
// --- But a click on a table that has since changed is refused, with the current table attached.
await assert.rejects(roll(active,[2,3],seen),error=>status(409,/table changed/i)(error)&&(error as Refused).state?.stage==="action");
await assert.rejects(send(active,"endTurn",{},state.revision+1),status(409),"A revision from the future is never valid");
// Answers to a trade do not depend on each other, or on the revision they were sent from.
const rich=(s:GameState)=>{for(const p of s.players)p.resources={lumber:2,brick:2,grain:2,wool:2,ore:2};};
tamper(active.code,rich);
state=await act(active,"offerTrade",{give:{lumber:1},receive:{ore:1}});
const offer=state.offers[0].id;seen=state.revision;
await Promise.all(others.slice(0,6).map(seat=>send(seat,"rejectTrade",{offer},seen)));
await Promise.all(others.slice(5).map(seat=>send(seat,"acceptTrade",{offer},seen)));
assert.equal((await view(active)).offers[0].acceptedBy?.length,2,"One of them had declined first");
state=await send(active,"confirmTrade",{offer,player:others[6].playerId},seen);state=await view(others[6]);
assert.equal(state.offers.length,0);assert.equal(state.players.find(p=>p.id===state.me)!.resources.lumber,3);
await assert.rejects(send(active,"endTurn",{},seen),status(409),"An accepted trade changes the active player's cards, so they look again");

// --- Everyone can discard at once after a seven.
state=await act(active,"endTurn");
const next=seats.find(seat=>seat.playerId===state.players[state.turnIndex].id)!;
const firstRound=state.revision;
state=await roll(next,[1,6],state.revision);
assert.equal(Object.keys(state.pendingDiscards!).length,8);
seen=state.revision;
const half={lumber:1,brick:1,grain:1,wool:1,ore:1};
const discarded=await Promise.all(seats.map(seat=>send(seat,"discard",{cards:half},seen)));
assert.equal(discarded.length,8);
state=await view(next);
assert.deepEqual(state.pendingDiscards,{});assert.ok(state.mustMoveRobber);
assert.ok(state.players.every(p=>p.resourceCount===5),"Each hand is halved exactly once");
// A selection made for an earlier seven never counts towards a later one.
tamper(next.code,s=>{rich(s);s.mustMoveRobber=false;s.stage="roll";});
state=await roll(next,[1,6],state.revision);
await assert.rejects(send(others[0],"discard",{cards:half},seen),status(409));
await assert.rejects(send(others[0],"discard",{cards:half},firstRound),status(409));

// --- When the clock ends a turn, the click that was meant for it is refused.
const timed=await table(3,{turnTimer:90}),late=await found(timed),watcher=timed.find(seat=>seat!==late)!;
seen=(await view(late)).revision;
for(let i=0;i<4;i++){wait(20_000);for(const seat of timed)await view(seat);}
wait(15_000);
state=await view(watcher);
assert.notEqual(state.players[state.turnIndex].id,late.playerId);
await assert.rejects(send(late,"roll",{},seen),status(409));

// --- A repeated request is applied once, even after the room has forgotten it.
const talk=await table(2,{}),text="Exactly once",id=crypto.randomUUID();
seen=(await view(talk[0])).revision;
const twice=await Promise.all([send(talk[0],"chat",{text},seen,id),send(talk[0],"chat",{text},seen,id)]);
assert.equal(twice.length,2);
await assert.rejects(send(talk[0],"chat",{text:"Different"},seen,id),status(400,/already used/));
const count=()=>(JSON.parse(stored(talk[0].code).state_json) as GameState).log.filter(item=>item.text===text).length;
assert.equal(count(),1);
// --- One seat cannot fill the host's storage: junk is not kept, and a flood is paced.
for(let i=0;i<300;i++){wait(500);await send(talk[1],"chat",{text:"\u0001".repeat(400),junk:"x".repeat(3000)},stored(talk[0].code).revision);}
assert.ok(stored(talk[0].code).state_json.length<600_000,"The worst case stays far below the browser's 5 MB storage limit");
assert.ok(!stored(talk[0].code).state_json.includes("xxxx"),"Requests are not stored in full");
await assert.rejects(send(talk[0],"chat",{text},seen,id),status(409),"A replay the room no longer remembers is refused, not repeated");
wait(25_000);
const now=()=>stored(talk[0].code).revision;let sent=0;
await assert.rejects(async()=>{for(;sent<100;sent++)await send(talk[1],"chat",{text:"flood"},now());},status(429));
assert.equal(sent,40);
await send(talk[0],"chat",{text:"Others are not affected"},now());
wait(1000);await send(talk[1],"chat",{text:"and it recovers"},now());
// --- Simultaneous writes all survive.
const crowd=await table(8,{});seen=(await view(crowd[0])).revision;
await Promise.all(crowd.map((seat,i)=>send(seat,"chat",{text:"Hello from "+i},seen)));
const greetings=(await view(crowd[0])).log.filter(item=>item.text.startsWith("Hello from "));
assert.equal(new Set(greetings.map(item=>item.text)).size,8);

// --- The owner can free a seat in the lobby.
const [owner,guest,other]=crowd;
await assert.rejects(act(guest,"removePlayer",{player:other.playerId}),status(400,/Only the owner/));
await assert.rejects(act(owner,"removePlayer",{player:owner.playerId}),status(400));
await assert.rejects(act(owner,"removePlayer",{player:"nobody"}),status(400,/already left/));
await assert.rejects(joinRoom(owner.code,"Ninth"),status(400,/full/));
state=await act(owner,"removePlayer",{player:guest.playerId});
assert.equal(state.players.length,7);assert.ok(state.log.some(item=>/Guest 1 was removed/.test(item.text)));
await assert.rejects(view(guest),status(401,/owner removed you/i));
await assert.rejects(act(guest,"chat",{text:"Still here"}),status(401,/owner removed you/i));
assert.equal((await joinRoom(owner.code,"Newcomer")).state.players.length,8,"The seat is free again");
await assert.rejects(act(active,"removePlayer",{player:others[0].playerId}),status(400),"Nobody can be removed during a game");
const publicText=JSON.stringify(await view(owner));
for(const secret of [guest.token,owner.token,"pace","removedTokens","positionSince","discardsSince","processedActions"])assert.ok(!publicText.includes(secret),"Clients never receive "+secret.slice(0,20));


// --- Joining twice with the same key takes one seat, and bad requests change nothing.
const [host]=await table(1,{}),key=newToken(),first=await joinRoom(host.code,"Twice",key);
assert.equal((await joinRoom(host.code,"Twice",key)).playerId,first.playerId);
await assert.rejects(joinRoom(host.code,"Short","abc"),status(400));
const before=stored(host.code);
for(const bad of [{},null,{token:5},{token:host.token,action:{}},{token:host.token,action:{type:"chat",data:[],requestId:crypto.randomUUID(),expectedRevision:0}},{token:host.token,action:null,join:{}}] as object[])
 {const reply=hosts.get(host.code)!.handle(bad as never);assert.ok(reply.status===200||(reply.status>=400&&reply.status<500),JSON.stringify(reply));}
assert.equal(stored(host.code).revision,before.revision);

// --- Closing the host's tab pauses the game: nobody is timed out for it, and everyone's seat still works.
const pausing=await table(3,{turnTimer:90}),turn=await found(pausing),copy=JSON.parse(JSON.stringify(hosts.get(turn.code)!.room));
wait(3*24*3_600_000);
hosts.set(turn.code,new RoomHost(copy));
state=await view(pausing[0]);
assert.equal(state.players[state.turnIndex].id,turn.playerId,"The turn is not skipped after a long pause");
assert.ok(state.players.every(p=>p.connected));assert.equal(state.ownerId,pausing[0].playerId);
assert.equal((await roll(turn,[2,3],(await view(turn)).revision)).stage,"action");
// The same goes for a host whose computer sleeps with the tab open.
const asleep=(await view(pausing[1])).turnIndex;wait(3_600_000);assert.equal((await view(pausing[1])).turnIndex,asleep);
// But a guest who really goes away is still skipped, and a host in a background tab never loses the room.
const away=await table(3,{}),gone=await found(away),here=away.filter(seat=>seat!==gone);
for(let i=0;i<12;i++){wait(15_000);for(const seat of here)await view(seat);}
state=await view(here[0]);if(gone!==away[0])assert.notEqual(state.players[state.turnIndex].id,gone.playerId);
const quietHost=await table(3,{});for(let i=0;i<12;i++){wait(15_000);for(const seat of quietHost.slice(1))await view(seat);}
assert.equal((await view(quietHost[1])).ownerId,quietHost[0].playerId);
// --- Someone who arrives after the start is told so, and can choose to watch.
{const seats=await table(3,{}),active=await found(seats),code=seats[0].code,token=newToken();
 const enter=async(name:string,token:string,watch=true)=>({...await ask(code,{token,join:{name,watch}}) as {playerId:string;state:PublicState},code,token});
 await assert.rejects(joinRoom(code,"Zed",token),status(423,/already started/));
 const zed=await enter("Zed",token);assert.equal(zed.state.players.length,3);assert.deepEqual(zed.state.spectators,[{id:zed.playerId,name:"Zed"}]);
 const text=JSON.stringify(zed.state);assert(!text.includes("token")&&zed.state.players.every(p=>Object.values(p.resources).every(n=>n===0)&&!p.devCards.length&&!p.victoryCards),"A spectator sees no hands and no keys");
 assert(zed.state.players.some(p=>p.resourceCount>0),"but does see how many cards each player holds");
 assert.equal((await enter("Zed",token)).playerId,zed.playerId,"Trying again is the same place");
 for(const [type,data] of [["roll",{}],["endTurn",{}],["offerTrade",{give:{lumber:1},receive:{ore:1}}],["discard",{cards:{}}],["updateSettings",{}],["removePlayer",{player:active.playerId}]] as const)await assert.rejects(act(zed,type,data),status(400,/watching/),type);
 assert.equal((await act(zed,"chat",{text:"Good luck"})).log.at(-1)!.name,"Zed");
 assert.equal((await joinRoom(code,"x",active.token)).playerId,active.playerId,"A saved seat is still a seat");
 // Watching never holds up the game, and the place is still there after a long nap.
 for(let i=0;i<5;i++){wait(20_000);for(const seat of seats)await view(seat);}assert.deepEqual((await view(active)).spectators,[]);
 assert.equal((await view(zed)).spectators!.length,1);assert.equal((await view(active)).players.length,3);
 await act(zed,"leave");await assert.rejects(view(zed),status(401));assert.equal((await view(active)).spectators!.length,0);
 for(let i=0;i<20;i++)await enter("W"+i,newToken());await assert.rejects(enter("Late",newToken()),status(400,/Too many/));
 for(let i=0;i<5;i++){wait(20_000);for(const seat of seats)await view(seat);}await enter("Later",newToken());}
console.log("Host checks passed: no false refusals, simultaneous discards, stale turns, single delivery, bounded storage, owner removal, private hands, pauses and absent players.");
