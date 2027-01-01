import assert from "node:assert/strict";
import {askedFor,nextOpenOffer,offerRole,offerWait} from "../lib/ui-state.ts";
import {shiftTimes} from "../lib/room-host.ts";
import {applyAction,automaticDiscardLimit,createPlayer,createRoom,discardLimit,heartbeat,OFFER_MS,OFFER_WAIT_MS,publicState,resolveSeven,startGame,validateSettings,RESOURCES,type GameState} from "../lib/game.ts";

let clock=Date.now();Date.now=()=>clock;
const cards=(n:number)=>({lumber:n,brick:n,grain:n,wool:n,ore:n});
function table(players=4,settings:object={}){
  const s=createRoom("TRADE1","P0","p0","t0",validateSettings({mapSize:"grand",...settings}));
  for(let i=1;i<players;i++)s.players.push(createPlayer("p"+i,"t"+i,"P"+i,i));
  startGame(s,"p0");s.stage="action";s.dice=[3,5];s.turnIndex=0;s.players.forEach(p=>{p.resources=cards(3);});
  return s;
}
const total=(s:GameState,id:string)=>RESOURCES.map(r=>s.players.find(p=>p.id===id)!.resources[r]).join("");
const refused=(s:GameState,actor:string,type:string,data:object,why:RegExp)=>{const before=JSON.stringify(s);assert.throws(()=>applyAction(s,actor,type,data),why);assert.equal(JSON.stringify(s),before,"A refused move changes nothing");};
const ask={give:{lumber:1},receive:{ore:1}};

// --- Several players may say yes. Nothing moves until the active player picks one of them.
let s=table();applyAction(s,"p0","offerTrade",ask);let offer=s.offers[0].id;
applyAction(s,"p1","acceptTrade",{offer});applyAction(s,"p2","acceptTrade",{offer});applyAction(s,"p3","rejectTrade",{offer});
assert.deepEqual([s.offers[0].acceptedBy,s.offers[0].rejectedBy],[["p1","p2"],["p3"]]);
assert.deepEqual(["p0","p1","p2"].map(id=>total(s,id)),["33333","33333","33333"]);
refused(s,"p1","confirmTrade",{offer,player:"p2"},/not your turn/i);
refused(s,"p0","confirmTrade",{offer,player:"p3"},/no longer accepting/i);
applyAction(s,"p0","confirmTrade",{offer,player:"p2"});
assert.deepEqual(["p0","p1","p2"].map(id=>total(s,id)),["23334","33333","43332"]);assert.equal(s.offers.length,0);
refused(s,"p0","confirmTrade",{offer,player:"p1"},/closed/i);

// --- A no can become a yes and back, and an offer survives everyone declining.
s=table(3);applyAction(s,"p0","offerTrade",ask);offer=s.offers[0].id;
applyAction(s,"p1","rejectTrade",{offer});applyAction(s,"p2","rejectTrade",{offer});assert.equal(s.offers.length,1);
applyAction(s,"p1","acceptTrade",{offer});assert.deepEqual([s.offers[0].acceptedBy,s.offers[0].rejectedBy],[["p1"],["p2"]]);
applyAction(s,"p1","rejectTrade",{offer});assert.deepEqual(s.offers[0].acceptedBy,[]);refused(s,"p0","confirmTrade",{offer,player:"p1"},/no longer accepting/i);
// Someone who says yes and then loses the card is no longer on the list.
applyAction(s,"p1","acceptTrade",{offer});s.players[1].resources.ore=0;applyAction(s,"p2","chat",{text:"hm"});assert.deepEqual(s.offers[0].acceptedBy,[]);
refused(s,"p1","acceptTrade",{offer},/do not have/i);

// --- On another player's turn you can offer to them. All see it, only they answer, and their yes settles it.
s=table();applyAction(s,"p2","offerTrade",ask);offer=s.offers[0].id;assert.equal(s.offers[0].target,"p0");
assert(["p0","p1","p3"].every(id=>publicState(s,id,1).offers.length===1));
refused(s,"p1","acceptTrade",{offer},/not available/i);refused(s,"p1","rejectTrade",{offer},/not available/i);
refused(s,"p2","offerTrade",{...ask,target:"p1"},/Only P0/);
applyAction(s,"p0","rejectTrade",{offer});assert.equal(s.offers.length,1);
applyAction(s,"p0","acceptTrade",{offer});assert.deepEqual([total(s,"p0"),total(s,"p2"),s.offers.length],["43332","23334",0]);
// Withdrawing your own offer leaves everyone else's.
applyAction(s,"p0","offerTrade",ask);applyAction(s,"p1","offerTrade",ask);applyAction(s,"p0","cancelTrade",{offer:s.offers[0].id});assert.deepEqual(s.offers.map(o=>o.from),["p1"]);
applyAction(s,"p0","endTurn",{});assert.equal(s.offers.length,0);refused(s,"p0","offerTrade",ask,/after the roll/i);

// --- Offers run out, whether or not anyone acts.
s=table();applyAction(s,"p0","offerTrade",ask);offer=s.offers[0].id;
clock+=OFFER_MS-1;s.players.forEach(p=>{p.lastSeen=clock;});assert.equal(heartbeat(s,"p1"),false);applyAction(s,"p1","acceptTrade",{offer});
clock+=1;refused(s,"p0","confirmTrade",{offer,player:"p1"},/closed/i);
assert.equal(heartbeat(s,"p1"),true);assert.equal(s.offers.length,0);

// --- A short wait between one player's offers. It holds nobody else up, and a trade that goes through ends it.
s=table();applyAction(s,"p0","offerTrade",ask);
refused(s,"p0","offerTrade",{give:{wool:1},receive:{ore:1}},/another offer in 5 s/);applyAction(s,"p1","offerTrade",ask);
applyAction(s,"p0","cancelTrade",{offer:s.offers.find(o=>o.from==="p0")!.id});clock+=OFFER_WAIT_MS-1;
refused(s,"p0","offerTrade",ask,/another offer in 1 s/);assert.equal(Math.ceil(offerWait(publicState(s,"p0",1),0,clock)),1,"Withdrawing does not skip it, and the page counts the same");
assert.equal(offerWait(publicState(s,"p0",1),60_000,clock+60_000),.001,"A clock a minute ahead still counts right");
shiftTimes(s,1000);refused(s,"p0","offerTrade",ask,/in 2 s/);shiftTimes(s,-1000);
clock+=1;applyAction(s,"p0","offerTrade",ask);offer=s.offers.find(o=>o.from==="p0")!.id;
applyAction(s,"p2","acceptTrade",{offer});applyAction(s,"p0","confirmTrade",{offer,player:"p2"});applyAction(s,"p0","offerTrade",ask);

// --- One offer is open at a time, however many there are, and it opens by itself only for someone who can act on it.
s=table(8);const seen=(id:string)=>publicState(s,id,1),opens=(id:string,before:GameState["offers"],open:string|null=null,writing=false)=>nextOpenOffer(before,seen(id),open,writing);
for(let i=1;i<8;i++)applyAction(s,"p"+i,"offerTrade",ask);
const first=s.offers[0].id;assert.equal(s.offers.length,7);
assert.equal(opens("p0",[]),first);assert.equal(opens("p1",[]),null,"Offers between others stay folded, and so does your own while someone else decides");
assert.equal(opens("p0",s.offers.slice(0,6),first),first,"A new offer never replaces the one being read");
assert.equal(opens("p0",s.offers),null,"One that was hidden stays hidden");assert.equal(opens("p0",[],null,true),null,"Nothing opens over a trade being written");
s.players[0].resources.ore=0;assert.equal(opens("p0",[]),null);assert.equal(offerRole(seen("p0"),s.offers[0]),"short");assert.equal(offerRole(seen("p5"),s.offers[0]),"look");
s.offers=[];applyAction(s,"p0","offerTrade",ask);offer=s.offers[0].id;let earlier=structuredClone(s.offers);
assert.equal(opens("p0",[]),offer);assert.equal(offerRole(seen("p0"),s.offers[0]),"mine");assert.equal(offerRole(seen("p3"),s.offers[0]),"ask");
applyAction(s,"p3","acceptTrade",{offer});assert.equal(opens("p0",earlier),offer,"A yes brings your hidden offer back");
assert.deepEqual([offerRole(seen("p0"),s.offers[0]),offerRole(seen("p3"),s.offers[0])],["taken","yes"]);
s.players[7].away=true;assert.equal(askedFor(seen("p0"),s.offers[0]).length,6);
for(let i=1;i<7;i++)applyAction(s,"p"+i,"rejectTrade",{offer});
assert.equal(opens("p0",s.offers,offer),null,"It folds away once everyone here has said no");assert.equal(offerRole(seen("p3"),s.offers[0]),"no");

// --- Turns follow the order of the seats, from the founding round on, whoever starts.
const starters=new Set<string>();
for(let n=0;n<40;n++){
  const g=createRoom("SEAT"+n,"P0","p0","t0",validateSettings({mapSize:"grand"}));for(let i=1;i<8;i++)g.players.push(createPlayer("p"+i,"t"+i,"P"+i,i));
  startGame(g,"p0");const round=g.setupOrder.slice(0,8),at=g.players.findIndex(p=>p.id===round[0]);starters.add(round[0]);
  assert.deepEqual(round,[...g.players.slice(at),...g.players.slice(0,at)].map(p=>p.id));assert.deepEqual(g.setupOrder.slice(8),[...round].reverse());
}
assert(starters.size>4,"The first player is still drawn");

// --- The discard limit follows the number of players unless the owner sets one.
assert.deepEqual([2,3,4,5,6,7,8].map(automaticDiscardLimit),[7,7,7,9,9,11,11]);
const owed=(players:number,held:number,settings={})=>{const s=table(players,settings);s.players.forEach(p=>{p.resources={...cards(0),wool:held};});resolveSeven(s);return s.pendingDiscards!.p1;};
assert.deepEqual([owed(4,7),owed(4,8),owed(6,9),owed(6,10),owed(8,11),owed(8,12)],[undefined,4,undefined,5,undefined,6]);
assert.deepEqual([owed(4,10,{discardLimit:10}),owed(8,8,{discardLimit:7})],[undefined,4]);
assert.deepEqual([undefined,0,"x",1,7.4,14,99].map(discardLimit=>validateSettings({discardLimit} as object).discardLimit),[0,0,0,7,7,14,14]);
const lobby=createRoom("LIMIT1","P0","p0","t0",validateSettings({}));lobby.players.push(createPlayer("p1","t1","P1",1));
applyAction(lobby,"p0","updateSettings",{discardLimit:12});applyAction(lobby,"p0","updateSettings",{targetPoints:8});assert.equal(discardLimit(lobby),12,"Other settings leave it alone");
applyAction(lobby,"p0","updateSettings",{discardLimit:0});assert.equal(discardLimit(lobby),7);refused(lobby,"p1","updateSettings",{discardLimit:14},/owner/i);
console.log("Trades with several takers, changed answers, off-turn offers, expiry and discard limits passed");
