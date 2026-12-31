import assert from "node:assert/strict";
import {existsSync,readFileSync,readdirSync,statSync} from "node:fs";
import {applyAction,createPlayer,createRoom,publicState,startGame,validateSettings} from "../lib/game.ts";
import {movesBetween} from "../lib/motion.ts";
import {GULLS,NEXT_GULL_S,RANK,SEA,SOUNDS,TAKES,awardsBetween,cuesBetween,ratchet,soundFile,taps} from "../lib/sounds.ts";

// Every sound is a real file that is served with the game, and nothing unused is shipped.
const effects=SOUNDS.flatMap(sound=>Array.from({length:TAKES[sound]},(_,take)=>soundFile(sound,take))),files=[...effects,SEA.file,...GULLS];
for(const file of files){assert(existsSync("public"+file),file+" is missing");assert(statSync("public"+file).size>1000,file+" is empty");}
assert.deepEqual(readdirSync("public/sounds").filter(name=>name.endsWith(".mp3")).sort(),files.map(file=>file.slice("/sounds/".length)).sort());
assert(effects.reduce((n,file)=>n+statSync("public"+file).size,0)<150_000,"Table sounds arrive quickly on a phone");
assert(files.reduce((n,file)=>n+statSync("public"+file).size,0)<900_000,"The sea stays a modest download");
for(const often of ["press","card","spend","piece","dice"] as const)assert(TAKES[often]>=3,"Common sounds vary");
assert(NEXT_GULL_S[0]>=20,"Gulls stay occasional");
assert(SOUNDS.every(sound=>sound==="press"||sound==="tick"||RANK[sound]>RANK.press),"Every event comes before a click");
assert(RANK.win>RANK.award&&RANK.award>RANK.turn&&RANK.turn>RANK.piece&&RANK.piece>RANK.card);
const credits=readFileSync("public/sounds/CREDITS.txt","utf8");for(const id of ["54-casino","piece-wobbles","s0581","s1427","s2115","s0266","s2573","CC0"])assert(credits.includes(id));

const s=createRoom("SOUND1","Ann","a","ta",validateSettings({mapSize:"standard",targetPoints:14}));
s.players.push(createPlayer("b","tb","Ben",1),createPlayer("c","tc","Cy",2));startGame(s,"a");
let revision=1;
const views=()=>["a","b","c"].map(id=>publicState(s,id,revision));
/** What each player hears for one step, in order. */
const step=(run:()=>void)=>{const before=views();run();revision++;const after=views();return ["a","b","c"].map((_,i)=>{const cues=cuesBetween(before[i],after[i],movesBetween(before[i],after[i]));assert(cues.length<3&&cues.every((cue,n)=>!n||cue.at-cues[n-1].at>=200),"Sounds take turns");return cues.map(cue=>cue.sound).join("+");}).join(",");};
s.stage="action";s.dice=[3,5];s.mustMoveRobber=false;s.freeRoads=0;s.turnIndex=s.players.findIndex(p=>p.id==="a");
s.players.forEach(p=>{p.resources={lumber:3,brick:3,grain:3,wool:3,ore:3};});
const trade={give:{lumber:1,brick:0,grain:0,wool:0,ore:0},receive:{lumber:0,brick:0,grain:0,wool:0,ore:1}};
const after=(id:string)=>s.players[(s.players.findIndex(p=>p.id===id)+1)%3].id,only=(id:string,sound:string)=>["a","b","c"].map(x=>x===id?sound:"").join(",");
assert.equal(step(()=>applyAction(s,"a","offerTrade",trade)),",offer,offer","Those asked hear an offer, the sender does not");
assert.equal(step(()=>applyAction(s,"b","acceptTrade",{offer:s.offers[0].id})),"offer,,","A yes calls the player who asked");
assert.equal(step(()=>applyAction(s,"a","confirmTrade",{offer:s.offers[0].id,player:"b"})),"card,card,","A trade is one card sound for the two who trade");
assert.equal(step(()=>applyAction(s,"a","chat",{text:"hello"})),",,","Chat is silent");
const edge=s.board!.edges[0],vertex=s.board!.vertices.find(v=>v.id===edge.a)!;s.buildings=[{vertex:vertex.id,owner:"a",kind:"settlement"}];
assert.equal(step(()=>applyAction(s,"a","buildRoad",{edge:edge.id})),"spend+piece,piece,piece","The builder hears the payment, then the piece");
assert.equal(step(()=>{s.roads.push({edge:s.board!.edges[1].id,owner:"a"});s.longestRoadOwner="a";}),"award,award,award","An award replaces the piece that won it");
{const [before]=views();revision++;s.longestRoadOwner="b";s.largestArmyOwner="c";const [now]=views();
 assert.deepEqual(awardsBetween(before,now),[{kind:"road",owner:"b",from:"a"},{kind:"army",owner:"c",from:null}]);assert.deepEqual(awardsBetween(now,now),[]);}
assert.equal(step(()=>{s.longestRoadOwner=null;}),",,","Losing an award is shown but not sounded");
assert.equal(step(()=>applyAction(s,"a","endTurn",{})),only(after("a"),"turn"),"Only the next player is called");
{const player=(id:string)=>s.players.find(p=>p.id===id)!,held=()=>s.players.map(p=>Object.values(p.resources).reduce((n,x)=>n+x,0)),before=held();
 const heard=step(()=>applyAction(s,after("a"),"roll",{})),now=held();
 assert.equal(heard,["a","b","c"].map(id=>{const i=s.players.indexOf(player(id));return now[i]>before[i]?"dice+card":"dice";}).join(","),"Cards are heard after the dice, by whoever gets them");}
const me=s.players[s.turnIndex].id;s.stage="action";s.dice=[3,5];s.mustMoveRobber=false;s.pendingDiscards={};
const set=()=>s.players.forEach(p=>{p.resources={lumber:4,brick:4,grain:4,wool:4,ore:4};});set();
assert.equal(step(()=>applyAction(s,me,"buyDev",{})),only(me,"card"),"Buying a progress card");
assert.equal(step(()=>applyAction(s,me,"bankTrade",{give:"lumber",receive:"ore"})),only(me,"card"),"Swapping with the bank");
set();s.pendingDiscards={[me]:10};assert.equal(step(()=>applyAction(s,me,"discard",{cards:{lumber:4,brick:4,grain:2,wool:0,ore:0}})),only(me,"spend"),"Discarding");
s.mustMoveRobber=false;s.pendingDiscards={};
for(const [card,sound,others] of [["road_building","spend","spend"],["plenty","card","spend"],["monopoly","card","spend"]]){
  set();s.freeRoads=0;const actor=s.players.find(p=>p.id===me)!;actor.playedDev=false;actor.devCards=[card];actor.newDevCards=[];s.buildings=[{vertex:vertex.id,owner:me,kind:"settlement"}];s.roads=[];
  assert.equal(step(()=>applyAction(s,me,"playDev",{card,a:"ore",b:"wool",resource:"ore"})),["a","b","c"].map(id=>id===me?sound:others).join(","),"Playing "+card);
}
set();s.freeRoads=0;
{const tile=s.board!.tiles.find(t=>t.id!==s.robberTile)!,victim=s.players.find(p=>p.id!==me)!.id;s.buildings=[{vertex:tile.vertices[0],owner:victim,kind:"settlement"}];s.mustMoveRobber=true;
 assert.equal(step(()=>applyAction(s,me,"moveRobber",{tile:tile.id,victim})),["a","b","c"].map(id=>id===me?"raider+card":id===victim?"raider+spend":"raider").join(","),"The raider settles, then the stolen card moves");}
s.pendingDiscards={};assert.equal(step(()=>{s.pendingDiscards={a:5};}),"turn,,","Owing a discard calls that player");
s.pendingDiscards={};assert.equal(step(()=>{s.robberTile=s.board!.tiles.find(t=>t.id!==s.robberTile)!.id;}),"raider,raider,raider");
assert.equal(step(()=>{s.status="finished";s.winnerId="b";s.longestRoadOwner="b";s.buildings.push({vertex:s.board!.vertices.at(-1)!.id,owner:"b",kind:"settlement"});}),"win,win,win","Winning comes before everything");
assert.equal(step(()=>{}),",,","The ending plays once");
// Only things that do something answer a click. Each element here is the selectors it matches, from itself outwards.
const at=(...chain:string[][])=>({closest:(list:string)=>{const found=chain.find(own=>list.split(",").some(part=>own.includes(part)));return found?{matches:(q:string)=>found.includes(q)}:null;}}) as unknown as Element;
const button=["button"],off=["button",":disabled"],own=["button","[data-own-sound]"],svg=["svg"],tile=["g"],spot=["g",'[role="button"]'];
assert(taps(at(button))&&taps(at(svg,button))&&taps(at(["a[href]"]))&&taps(at(["summary"]))&&taps(at(["path"],spot)));
const points={min:7,max:14,step:1};
assert.deepEqual(ratchet(10,10,points),[]);assert.equal(ratchet(10,11,points).length,1,"One tick for each notch");
assert.equal(ratchet(14,10,points).length,4);assert.equal(ratchet(0,100,{min:0,max:100,step:5}).length,6,"A long jump is a short run, not a rattle");
assert(ratchet(7,14,points).every((t,i,all)=>!i||t.at>all[i-1].at&&t.rate>all[i-1].rate)&&ratchet(14,7,points).every((t,i,all)=>!i||t.rate<all[i-1].rate));
for(const quiet of [at(tile,svg),at(["div"]),at(["input"]),at(["input",'input[type="range"]']),at(svg,off),at(svg,own),at(["g","[data-own-sound]",'[role="button"]']),null])assert(!taps(quiet));
console.log("Recordings, credits, download size and sounds that take turns passed");
