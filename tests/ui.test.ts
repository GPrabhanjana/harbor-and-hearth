import assert from "node:assert/strict";
import {readFileSync, unlinkSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {build} from "esbuild";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {applyAction,createRoom,createPlayer,publicState,validateSettings,RESOURCES,type Inventory} from "../lib/game.ts";
import {handEntries,changeTradeQuantity,tradeDraftState,CARD_FEEDBACK_MS,CARD_MOTION_MS,CARD_STAGGER_MS} from "../lib/ui-state.ts";

const empty=():Inventory=>({lumber:0,brick:0,grain:0,wool:0,ore:0});
function fixture(){
  const s=createRoom("UIREVW","A","a","ta",validateSettings({maxPlayers:3}));
  s.players.push(createPlayer("b","tb","B",1),createPlayer("c","tc","C",2));
  s.status="playing";s.stage="action";
  for(const p of s.players)for(const r of RESOURCES){p.resources[r]=3;s.bank[r]-=3;}
  return s;
}
let inventory={...empty(),lumber:2,brick:2,ore:1};
for(const stacked of [true,false]){
  const before=handEntries(inventory,stacked),after=handEntries({...inventory,lumber:1},stacked);
  assert.deepEqual(before.filter(c=>c.resource!=="lumber"),after.filter(c=>c.resource!=="lumber"),"Changing timber must not remount other cards");
  assert.equal(new Set(before.map(c=>c.key)).size,before.length);
}
let draft=empty();
for(let i=0;i<150;i++)draft=changeTradeQuantity(draft,"ore",1);
assert.equal(draft.ore,95);
assert.equal(changeTradeQuantity(draft,"ore",1).ore,95);
assert.equal(changeTradeQuantity(empty(),"ore",1,undefined,{...empty(),ore:1}).ore,0);
assert.equal(changeTradeQuantity({...empty(),ore:1},"ore",-1,undefined,{...empty(),ore:1}).ore,0);
draft=empty();
for(let i=0;i<8;i++)draft=changeTradeQuantity(draft,"grain",1,{...empty(),grain:3});
assert.equal(draft.grain,3);
assert.equal(changeTradeQuantity(empty(),"grain",-1).grain,0);

let s=fixture();
const give={...empty(),lumber:1},receive={...empty(),ore:1};
assert.equal(tradeDraftState(publicState(s,"a",1),give,receive,null).canPost,true);
assert.equal(tradeDraftState(publicState(s,"b",1),give,receive,null).canPost,false);
applyAction(s,"a","offerTrade",{give,receive});
const offer=s.offers[0];
assert.equal(tradeDraftState(publicState(s,"b",1),receive,give,offer.id).canPost,true);
applyAction(s,"b","offerTrade",{give:receive,receive:give,target:"a"});
assert.equal(tradeDraftState(publicState(s,"a",2),give,receive,s.offers.find(o=>o.from==="b")!.id).canPost,true);
applyAction(s,"b","rejectTrade",{offer:offer.id});
assert.equal(tradeDraftState(publicState(s,"b",2),receive,give,offer.id).canPost,false);
assert.equal(tradeDraftState(publicState(s,"a",2),give,receive,"closed").canPost,false);
for(const stage of ["roll","setup","finished"] as const){
  const view=publicState(s,"a",3);view.stage=stage;
  assert.equal(tradeDraftState(view,give,receive,null).canPost,false);
}
for(const altered of [{mustMoveRobber:true},{pendingDiscards:{b:4}},{status:"finished" as const}]){
  assert.equal(tradeDraftState({...publicState(s,"a",3),...altered},give,receive,null).canPost,false);
}
assert.equal(tradeDraftState(publicState(s,"a",3),give,give,null).canPost,false);
assert.equal(tradeDraftState(publicState(s,"a",3),empty(),receive,null).canPost,false);
assert.equal(tradeDraftState(publicState(s,"a",3),give,empty(),null).canPost,false);
assert.equal(tradeDraftState(publicState(s,"a",3),{...give,lumber:4},receive,null).canPost,false);
for(const invalid of [-1,1.5,96,NaN,Infinity]){
  assert.equal(tradeDraftState(publicState(s,"a",3),give,{...receive,ore:invalid},null).canPost,false);
}
// Every composer decision matches the authoritative offer validation for active-player drafts.
let acceptedDrafts=0;
for(let i=0;i<600;i++){
  const state=fixture(),give=empty(),receive=empty();
  give[RESOURCES[i%5]]=Math.floor(i/5)%5;
  receive[RESOURCES[Math.floor(i/25)%5]]=Math.floor(i/125)%4;
  const expected=tradeDraftState(publicState(state,"a",1),give,receive,null).canPost;
  let accepted=true;try{applyAction(state,"a","offerTrade",{give,receive});}catch{accepted=false;}
  assert.equal(expected,accepted,"Composer and server must agree");
  if(accepted)acceptedDrafts++;
}
assert(acceptedDrafts>100&&acceptedDrafts<500,"Exercise both accepted and rejected offers");
assert(CARD_MOTION_MS+4*CARD_STAGGER_MS<CARD_FEEDBACK_MS,"All resource animations must finish before removal");

const source=readFileSync(resolve("app/game-client.tsx"),"utf8");
for(const filler of ["No account needed","Your friends. Your table.","A table for your crew","Original island adventures.","GATHER · TRADE · BUILD","MotionControl","harbor-reduced-motion"]){
  assert(!source.includes(filler),"Removed copy/control: "+filler);
}
assert(source.includes('href="https://gprabhanjana.netlify.app"'));
assert(source.includes("current === draft"),"Sending chat must not delete a newer draft");
assert(source.includes("game.log.at(-1)?.id"),"A capped log still updates with new events");
const css=readFileSync(resolve("app/card-feedback.css"),"utf8")+readFileSync(resolve("app/review-polish.css"),"utf8");
assert(css.includes("var(--feedback-duration,1800ms)")&&css.includes("var(--card-motion-duration,1300ms)"));
assert(!css.includes(".card-feedback{animation-duration:1.6s}"));
assert(readFileSync(resolve("app/table.css"),"utf8").includes("@media(prefers-reduced-motion:reduce)"));
assert(!readFileSync(resolve("index.html"),"utf8").includes("Gather. Trade. Build."));

// Compile the real components, not snapshots copied into the tests. This verifies server rendering,
// useful labels, disabled controls, and content. It is not a substitute for browser interaction QA.
const compiled=resolve("tests/.ui-review-"+crypto.randomUUID()+".mjs");
try{
  await build({stdin:{contents:source+"\nexport {RulesPanel,Landing,Lobby,MapRecommendation,TradePanel,ResourceHand,makePreview,GameTable};",resolveDir:resolve("app"),loader:"tsx"},outfile:compiled,bundle:true,platform:"node",format:"esm",packages:"external",alias:{"@":process.cwd()},jsx:"automatic",logLevel:"silent"});
  const ui=await import(pathToFileURL(compiled).href);
  const noop=()=>{}, game=ui.makePreview(),me=game.players.find((p:any)=>p.id===game.me);
  const table=renderToStaticMarkup(createElement(ui.GameTable,{game,act:async()=>true,busy:false,clearError:noop,leave:noop,preview:true}));
  assert(table.includes('aria-label="Game menu"')&&table.includes('aria-label="How to play"'));
  const home=renderToStaticMarkup(createElement(ui.Landing,{screen:"home",settings:game.settings,setScreen:noop,error:""}));
  assert(home.includes("Built by")&&home.includes("gprabhanjana.netlify.app"));
  assert(home.includes("Create room")&&home.includes("Join with code")&&home.includes("Practice"));
  assert(home.includes('name="playerName"')&&!home.includes("Island size"),"Name is entered on the main menu; settings belong only in the lobby");
  assert(!source.includes('setScreen("create")'),"Creating must not open a second setup screen");
  const lobby=renderToStaticMarkup(createElement(ui.Lobby,{game:{...game,status:"lobby"},act:async()=>true,leave:noop,setToast:noop}));
  assert.equal((lobby.match(/class="seat (?:open|occupied)"/g)||[]).length,8);
  assert(lobby.includes("Island size")&&!lobby.includes("<span>Players</span>")&&!lobby.includes("Use Island"));
  for(const [size,players,expected]of [["standard",4,""],["compact",1,""],["compact",8,"too small"],["grand",3,"too large"]] as const){
    const warning=renderToStaticMarkup(createElement(ui.MapRecommendation,{size,players}));
    if(expected)assert(warning.includes(expected));else assert.equal(warning,"");
    assert(!warning.includes("<button"),"Map hints must never add another apply button");
  }
  const guide=renderToStaticMarkup(ui.RulesPanel({close:noop,game}).props.children);
  for(const text of ["Starting settlements","Player offers","Harbors","Seven, discarding","Scoring","Progress cards","house rules","3:1","2:1"])assert(guide.includes(text),text);
  assert.equal((guide.match(/<details/g)||[]).length,10);
  assert(guide.includes("Building costs")&&guide.includes("Resource symbols"));
  const hand=renderToStaticMarkup(createElement(ui.ResourceHand,{resources:{lumber:20,brick:20,grain:20,wool:20,ore:20},onTrade:noop}));
  assert.equal((hand.match(/class="hand-card"/g)||[]).length,5,"Large hands form five resource stacks");
  assert(hand.includes("100 resource cards"));
  const tradeProps={game,me,give:"lumber",receive:"ore",setGive:noop,setReceive:noop,offerGive:give,offerReceive:receive,setOfferGive:noop,setOfferReceive:noop,tab:"players",setTab:noop,counterOfferId:null,act:async()=>true,busy:true,close:noop};
  const trade=renderToStaticMarkup(createElement(ui.TradePanel,tradeProps));
  assert(trade.includes('class="trade-grid" disabled=""'),"Pending exchanges lock quantity inputs");
  assert(trade.includes('aria-label="Trade partner"')&&trade.includes("Post offer"));
  const harbor=renderToStaticMarkup(createElement(ui.TradePanel,{...tradeProps,tab:"harbor"}));
  assert(harbor.includes("Exchange")&&!harbor.includes("Post offer"));
}finally{try{unlinkSync(compiled);}catch{}}
console.log("UI review passed: 600 client/server draft comparisons, stable hands, motion timing, rendered guide/landing/trade checks.");
