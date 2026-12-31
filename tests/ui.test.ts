import assert from "node:assert/strict";
import {existsSync, readFileSync, statSync, unlinkSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {build} from "esbuild";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {applyAction,createBoard,createRoom,createPlayer,publicState,scaledProgressDeck,validateSettings,COLORS,RESOURCES,type Inventory} from "../lib/game.ts";
import {handEntries,changeTradeQuantity,tradeDraftState,bankDeal,newMessages} from "../lib/ui-state.ts";

const empty=():Inventory=>({lumber:0,brick:0,grain:0,wool:0,ore:0});
function fixture(){
  const s=createRoom("UIREVW","A","a","ta",validateSettings({maxPlayers:3}));
  s.players.push(createPlayer("b","tb","B",1),createPlayer("c","tc","C",2));
  s.status="playing";s.stage="action";s.board=createBoard("compact","UIREVW");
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
assert.equal(tradeDraftState(publicState(s,"b",1),give,receive,null).canPost,true,"Anyone may offer the active player a trade");
applyAction(s,"a","offerTrade",{give,receive});
const offer=s.offers[0];
assert.equal(tradeDraftState(publicState(s,"b",1),receive,give,offer.id).canPost,true);
applyAction(s,"b","offerTrade",{give:receive,receive:give,target:"a"});
assert.equal(tradeDraftState(publicState(s,"a",2),give,receive,s.offers.find(o=>o.from==="b")!.id).canPost,true);
applyAction(s,"b","rejectTrade",{offer:offer.id});
assert.equal(tradeDraftState(publicState(s,"b",2),receive,give,offer.id).canPost,true,"Declining does not stop you countering later");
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
// The Bank button must agree with the rules engine about what the bank accepts.
let bankDeals=0;
for(let i=0;i<500;i++){
  const state=fixture(),give=empty(),receive=empty(),a=RESOURCES[i%5],b=RESOURCES[(i%5+1+Math.floor(i/5)%4)%5];
  // One or two kinds given, in amounts around whole sets, for up to three cards of one or two other kinds.
  give[a]=[3,4,5,8][Math.floor(i/20)%4];if(i%3)give[b]=[0,4,2][Math.floor(i/80)%3];
  const others=RESOURCES.filter(r=>r!==a&&(i%7===0||r!==b));receive[others[i%others.length]]++;if(i%2)receive[others[(i+1)%others.length]]++;
  for(const r of RESOURCES)state.players[0].resources[r]=8;state.bank=i%11?state.bank:{...empty(),[a]:9,[b]:9};
  const {ready}=bankDeal(give,receive,{lumber:4,brick:4,grain:4,wool:4,ore:4},state.bank),before=structuredClone(state);
  let accepted=true;try{applyAction(state,"a","bankTrade",{give,receive});}catch{accepted=false;}
  assert.equal(ready,accepted,"Bank button and rules must agree: "+JSON.stringify({give,receive}));
  for(const r of RESOURCES){
    const change:number=accepted?receive[r]-give[r]:0;
    assert.equal(state.players[0].resources[r]-before.players[0].resources[r],change);assert.equal(before.bank[r]-state.bank[r],change);
  }
  if(accepted)bankDeals++;
}
assert(bankDeals>40&&bankDeals<400,"Exercise both accepted and refused bank trades: "+bankDeals);
{ // The reported case: two different sets for two different cards, in one trade.
  const s=fixture();s.players[0].resources={lumber:4,brick:4,grain:0,wool:0,ore:0};
  applyAction(s,"a","bankTrade",{give:{...empty(),lumber:4,brick:4},receive:{...empty(),wool:1,ore:1}});
  assert.deepEqual(s.players[0].resources,{lumber:0,brick:0,grain:0,wool:1,ore:1});
  for(const bad of [{give:{...empty(),wool:-4},receive:{...empty(),ore:-1}},{give:empty(),receive:empty()},{give:"lumber",receive:"lumber"},{give:null,receive:null},{}])
    assert.throws(()=>applyAction(s,"a","bankTrade",bad));
}

{ // Points to win and the clock: sensible defaults, only offered values, and nobody but the owner sets them.
  const s=createRoom("PACE42","A","a","ta",validateSettings({}));s.players.push(createPlayer("b","tb","B",1));
  assert.deepEqual([s.settings.targetPoints,s.settings.turnTimer],[10,90]);
  for(const [sent,kept] of [[7,7],[14,14],[12,12],[6,7],[1,7],[15,14],[40,14],["x",10]] as const){applyAction(s,"a","updateSettings",{targetPoints:sent});assert.equal(s.settings.targetPoints,kept);}
  applyAction(s,"a","updateSettings",{targetPoints:8});
  for(const [sent,kept] of [[60,60],[120,120],[180,180],[90,90],[0,90],[7,90]]){applyAction(s,"a","updateSettings",{turnTimer:sent});assert.equal(s.settings.turnTimer,kept);}
  assert.equal(s.settings.targetPoints,8,"Changing the clock keeps the points");
  assert.throws(()=>applyAction(s,"b","updateSettings",{targetPoints:7}),/owner/i);
  Object.assign(s.settings,{variant:"generous",turnTimer:0}); // a lobby saved before these were removed
  applyAction(s,"a","start",{});
  assert.equal(s.settings.turnTimer,90,"Every game has a clock");assert(!("variant" in s.settings));
  assert(s.players.every(p=>Object.values(p.resources).every(n=>n===0)),"Nobody starts with extra cards");
}

const source=readFileSync(resolve("app/game-client.tsx"),"utf8");
for(const filler of ["No account needed","Your friends. Your table.","A table for your crew","Original island adventures.","GATHER · TRADE · BUILD","MotionControl","harbor-reduced-motion"]){
  assert(!source.includes(filler),"Removed copy/control: "+filler);
}
assert(source.includes('href="https://gprabhanjana.netlify.app"'));
assert(source.includes("current === draft"),"Sending chat must not delete a newer draft");
assert(readFileSync(resolve("app/table-log.tsx"),"utf8").includes("game.log.at(-1)?.id"),"A capped log still updates with new events");
const css=["globals","table","card-feedback","title-screen","review-polish","lobby","mobile"].map(name=>readFileSync(resolve("app/"+name+".css"),"utf8")).join("\n");
for(const loop of ["target-glow","dice-ready"])assert(!css.includes(loop),"Idle looping animation is back: "+loop);
assert(readFileSync(resolve("app/table.css"),"utf8").includes("@media(prefers-reduced-motion:reduce)"));
// Waves, boats and a raised raider may idle; anything asking for a click beats a few times and then stops.
for(const [,name] of css.matchAll(/animation:([\w-]+)[^;}]*infinite/g))assert(["swell","boat-rock","raider-hover","voyage"].includes(name),"Unexpected endless animation: "+name);
assert(!readFileSync(resolve("index.html"),"utf8").includes("Gather. Trade. Build."));
// Phones lack the fonts a PC has, so every font must be one the game serves itself.
const fonts=readFileSync(resolve("app/fonts.css"),"utf8"), served=[...fonts.matchAll(/@font-face\{font-family:"([^"]+)";src:url\("\/([^"]+)"\)/g)];
assert.deepEqual([...new Set(served.map(font=>font[1]))],["Caprasimo","Ubuntu"]);
for(const [,,file] of served)assert(existsSync(resolve("public",file)),"Missing font: "+file);
assert(/--game-font:"Ubuntu"/.test(fonts)&&/--title-font:"Caprasimo"/.test(fonts));
const loaded=[...readFileSync(resolve("app/styles.ts"),"utf8").matchAll(/import "\.\/(.+\.css)"/g)].map(match=>match[1]);
for(const name of loaded.filter(name=>name!=="fonts.css"))assert(!/Cooper Black|Trebuchet|Arial|Georgia|Segoe/.test(readFileSync(resolve("app",name),"utf8")),name+" names a font only some devices have");
for(const page of ["index.html","board-preview/index.html"]){const html=readFileSync(resolve(page),"utf8");assert(html.includes('.boot b{font:900 clamp(34px,6vw,60px)/1 "Caprasimo"')&&html.includes('href="/fonts/caprasimo.woff2" crossorigin'),page+" loading screen font");}

{ // Pieces keep a dark line that stands out from every player's colour and from everything they are drawn on.
  const table=readFileSync(resolve("app/table.css"),"utf8");
  const rule=(selector:string,property:string)=>{
    const found=table.match(new RegExp("[}\\n]"+selector.replace(/[.*[\]]/g,"\\$&")+"\\{(?:[^}]*;)?"+property+":([^;}]+)"))?.[1];
    assert(found,`${selector} has no ${property}`);
    return found.replace(/var\((--[\w-]+)\)/g,(_,name)=>table.match(new RegExp(name+":(#\\w+)"))![1]);
  };
  const rgb=(hex:string)=>(hex.length===4?[...hex.slice(1)].map(c=>c+c):hex.slice(1).match(/../g)!).map(c=>parseInt(c,16));
  const light=(color:number[])=>{const [r,g,b]=color.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
  const contrast=(a:number[],b:number[])=>{const [x,y]=[light(a),light(b)];return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
  const line=rgb(rule(".building-piece>*,.piece-icon>*","stroke"));
  for(const other of [".road-shadow",".edge-outline",".vertex-outline"])assert.deepEqual(rgb(rule(other,"stroke")),line,other+" uses the same line as the pieces");
  assert(Number(rule(".piece-icon>*","stroke-width"))>=2,"The line stays visible on a small button");
  assert.equal(rule(".piece-icon>*","fill"),"currentColor");
  const grounds=[".action-button",".action-button.selected",".side-panel",".table-sea"].flatMap(name=>rule(name,"background").match(/#\w{3,6}/g)!)
    .concat([...table.matchAll(/\.terrain-\w+\{fill:(#\w+)\}/g)].map(match=>match[1]),rule(".beach polygon","fill"),rule(".shallows polygon","fill"));
  assert(grounds.length>=16,"Every button state, tile and the sea is checked");
  for(const ground of grounds)assert(contrast(line,rgb(ground))>=3,"Piece line is lost on "+ground);
  // An unavailable button fades its icon, which must still be recognisable.
  const faded=rgb(rule(".action-button[aria-disabled=true]","background")),opacity=Number(rule(".action-button[aria-disabled=true] .action-icon","opacity"));
  assert(contrast(line.map((v,i)=>v*opacity+faded[i]*(1-opacity)),faded)>=3,"Unavailable piece icons are too faint");
  assert.equal(new Set(COLORS).size,8);
  for(const color of COLORS)assert(contrast(line,rgb(color))>=3,"Piece line is lost against player colour "+color);
}

// Compile the real components, not snapshots copied into the tests. This verifies server rendering,
// useful labels, disabled controls, and content. It is not a substitute for browser interaction QA.
const compiled=resolve("tests/.ui-review-"+crypto.randomUUID()+".mjs");
try{
  await build({stdin:{contents:source+"\nexport {PieceIcon,RulesPanel,Landing,Lobby,MapRecommendation,TradePanel,ResourceHand,makePreview,GameTable,LoadingScreen};",resolveDir:resolve("app"),loader:"tsx"},outfile:compiled,bundle:true,platform:"node",format:"esm",packages:"external",alias:{"@":process.cwd()},jsx:"automatic",logLevel:"silent"});
  const ui=await import(pathToFileURL(compiled).href);
  const noop=()=>{}, game=ui.makePreview(),me=game.players.find((p:any)=>p.id===game.me);
  const decks=Array.from({length:40},()=>ui.makePreview().devDeck as string[]);
  assert(new Set(decks.map(d=>d.at(-1))).size>1&&new Set(decks.map(String)).size>30,"Practice draws are random");
  for(const deck of decks)assert.deepEqual([...deck,...Array(4).fill("knight")].sort(),scaledProgressDeck(3).sort(),"Practice uses the real deck");
  const table=renderToStaticMarkup(createElement(ui.GameTable,{game,act:async()=>true,busy:false,clearError:noop,leave:noop,preview:true}));
  for(const text of ['class="table-hand"','aria-label="Bank"','aria-label="Actions"','role="status"><b>Your turn'])assert(table.includes(text),text);
  assert.equal((table.match(/class="turn-button/g)||[]).length,1,"One button rolls and ends the turn");
  assert(table.indexOf('data-player="ravi"')<table.indexOf('data-player="maya"'),"Your own panel comes last, next to your hand");
  assert(table.includes("Progress card, unavailable")===false&&table.includes('aria-label="Settlement, unavailable: '),"Faded buttons say why");
  assert(table.includes('aria-label="Game menu"')&&table.includes('aria-label="How to play"'));
  assert.equal((table.match(/class="piece-icon"/g)||[]).length,6,"Buttons and flying pieces share one drawing");
  for(const color of COLORS)for(const kind of ["road","settlement","city"]){
    const icon=renderToStaticMarkup(createElement(ui.PieceIcon,{kind,color}));
    assert(icon.includes(`class="piece-icon" style="color:${color}"`)&&!/ (?:fill|stroke)=/.test(icon),"Piece icons take their colours from the shared rule: "+kind);
  }
  const cards=renderToStaticMarkup(createElement(ui.ResourceHand,{resources:me.resources,progress:3,cards:["knight","monopoly","victory"]}));
  assert(cards.includes("Knight, Monopoly, Victory point")&&(cards.match(/progress-art/g)||[]).length===3,"Each progress card has its own picture");
  const loading=renderToStaticMarkup(createElement(ui.LoadingScreen,{code:"ABC234",hosting:false,problem:"",retry:noop,home:noop}));
  assert(loading.includes("Room ABC234")&&/class="loading-actions waiting"/.test(loading)&&/\.waiting\{visibility:hidden\}/.test(css),"Help waits, unseen, until loading is slow");
  assert(renderToStaticMarkup(createElement(ui.LoadingScreen,{code:"ABC234",hosting:false,problem:"No answer",retry:noop,home:noop})).includes('class="loading-actions"'));
  const home=renderToStaticMarkup(createElement(ui.Landing,{screen:"home",settings:game.settings,setScreen:noop,error:""}));
  // The picture always comes first; the video is only added in the browser, so it can be skipped to save motion or data.
  assert(home.includes("/home/island-wide.webp")&&home.includes("/home/island-tall.webp")&&!home.includes("<video"),"Home starts with a still picture");
  for(const shot of ["wide","tall"]){
    assert(existsSync(resolve(`public/home/island-${shot}.webp`))&&statSync(resolve(`public/home/island-${shot}.mp4`)).size<6_000_000,"Home video is present and small: "+shot);
  }
  const scene=readFileSync(resolve("app/home-scene.tsx"),"utf8"),tall=scene.match(/TALL = "([^"]+)"/)![1];
  assert(css.includes(`@media${tall}{`)&&readFileSync(resolve("index.html"),"utf8").includes(tall),"Page, styles and preload agree on which picture to use");
  assert(scene.includes("prefers-reduced-motion")&&scene.includes("saveData"));
  assert(home.includes("Built by")&&home.includes("gprabhanjana.netlify.app"));
  assert(home.includes("Create room")&&home.includes("Join with code")&&home.includes("Practice"));
  assert(home.includes('name="playerName"')&&!home.includes("Island size"),"Name is entered on the main menu; settings belong only in the lobby");
  assert(!source.includes('setScreen("create")'),"Creating must not open a second setup screen");
  const lobby=renderToStaticMarkup(createElement(ui.Lobby,{game:{...game,status:"lobby"},act:async()=>true,leave:noop,setToast:noop}));
  assert.equal((lobby.match(/class="seat (?:open|occupied)"/g)||[]).length,8);
  assert(lobby.includes("Island size")&&!lobby.includes("<span>Players</span>")&&!lobby.includes("Use Island"));
  // Start (or who is being waited for) sits outside everything that scrolls, and says why it can't be used yet.
  const startBar=lobby.slice(lobby.indexOf('class="lobby-start"'));
  assert(lobby.indexOf("</aside>")<lobby.indexOf('class="lobby-start"')&&/Start game|Waiting for \S+ to start/.test(startBar));
  const alone=renderToStaticMarkup(createElement(ui.Lobby,{game:{...game,status:"lobby",ownerId:game.me,players:game.players.filter((p:{id:string})=>p.id===game.me)},act:async()=>true,leave:noop,setToast:noop}));
  assert(alone.includes("At least one more player has to join.")&&/<button class="primary full start-game" disabled/.test(alone));
  assert(/\.lobby-page\{position:fixed;[^}]*overflow:hidden/.test(css)&&/\.settings-body\{[^}]*overflow-y:auto/.test(css),"The lobby page itself never scrolls");
  assert(/\.setting-switch\{position:relative/.test(css),"The hidden checkbox stays inside the settings box, or pressing it scrolls the whole page");
  assert(lobby.includes("6s and 8s never touch")&&lobby.includes("Same as the board game.")&&!/Generous|No turn clock/.test(lobby),"Layout and points explain themselves");
  const slider=(html:string,label:string)=>html.match(/<input[^>]*type="range"[^>]*>/g)!.find(tag=>tag.includes(`aria-label="${label}"`))!;
  for(const [label,says] of [["Points to win","10 points"],["Discard limit","7 cards"]])
    for(const part of ['min="7"','max="14"','step="1"',`aria-valuetext="${says}"`])assert(slider(lobby,label).includes(part),label+" slider: "+part);
  assert.deepEqual([lobby,alone].map(html=>slider(html,"Points to win").includes("disabled")),[game.ownerId!==game.me,false],"Only the owner can move the sliders");
  for(const [size,players,expected]of [["standard",4,""],["compact",1,""],["compact",8,"too small"],["grand",3,"too large"]] as const){
    const warning=renderToStaticMarkup(createElement(ui.MapRecommendation,{size,players}));
    if(expected)assert(warning.includes(expected));else assert.equal(warning,'<p class="map-recommendation" role="status"></p>',"The warning's line is there before the warning is");
    assert(!warning.includes("<button"),"Map hints must never add another apply button");
  }
  // Nothing moves when a hint changes: every version of it already has its room.
  for(const hint of ["6s and 8s never touch","like the board game","Everything is random","A shorter game.","A longer game.","The map may fill up before a win."])assert(lobby.includes(hint),hint);
  assert.equal((lobby.match(/class="steady-hint"/g)||[]).length,4);
  assert(/\.steady-hint>span\{grid-area:1\/1\}/.test(css)&&/\.turn-ribbon\{[^}]*width:min\([^}]*height:46px/.test(css),"Hints and the turn banner keep one size");
  const coastal=(coastalStarts:boolean)=>renderToStaticMarkup(createElement(ui.Lobby,{game:{...game,status:"lobby",ownerId:game.me,settings:{...game.settings,coastalStarts}},act:async()=>true,leave:noop,setToast:noop})).match(/Coastal starts<\/span>.*?<\/label>/)![0];
  assert(!coastal(false).includes("checked")&&coastal(true).includes("checked"),"Coastal starts is a switch");
  assert(/24 land · 10 harbors<\/p>/.test(lobby)&&!/Flexible routes|Free starts inland/.test(lobby),"Landscapes are named, not described");
  // Away: a tag for everyone, and a way back that only the player who is away sees.
  const awayTable=(who:string)=>renderToStaticMarkup(createElement(ui.GameTable,{game:{...game,players:game.players.map((p:{id:string})=>p.id===who?{...p,away:true}:p)},act:async()=>true,busy:false,error:"",clearError:noop,leave:noop}));
  const mineAway=awayTable(game.me),otherAway=awayTable(game.players.find((p:{id:string})=>p.id!==game.me).id);
  assert(mineAway.includes("You are marked away")&&/<button>I(?:'|&#x27;)m back<\/button>/.test(mineAway));
  assert(!otherAway.includes("You are marked away")&&(otherAway.match(/class="away-tag"/g)||[]).length===1);
  assert(/\.away-notice\{position:absolute/.test(css),"The notice lies over the sea and moves nothing");
  const guide=renderToStaticMarkup(ui.RulesPanel({close:noop,game}).props.children);
  const seaGuide=renderToStaticMarkup(ui.RulesPanel({close:noop,game:{...game,settings:{...game.settings,coastalStarts:true}}}).props.children);
  assert(guide.includes("no coast or harbor starts")&&!seaGuide.includes("no coast or harbor starts")&&seaGuide.includes("Coastal starts are on"));
  for(const text of ["Starting settlements","Player offers","Harbors","Seven, discarding","Scoring","Progress cards","house rules","3:1","2:1"])assert(guide.includes(text),text);
  assert.equal((guide.match(/<details/g)||[]).length,10);
  assert.equal((guide.match(new RegExp(`class="piece-icon" style="color:${me.color}"`,"g"))||[]).length,3,"The guide shows your own pieces");
  assert(guide.includes("Building costs")&&guide.includes("Resource symbols"));
  const hand=renderToStaticMarkup(createElement(ui.ResourceHand,{resources:{lumber:20,brick:20,grain:20,wool:20,ore:20},onTrade:noop}));
  assert.equal((hand.match(/class="hand-card"/g)||[]).length,5,"Large hands form five resource stacks");
  assert(hand.includes("100 resource cards"));
  // Cards in the air: no room before they set off, an open place while they fly, the card only once it lands.
  const zero={lumber:0,brick:0,grain:0,wool:0,ore:0},one={...zero,ore:1},flying={mine:one,coming:zero,cards:["knight"],comingCards:0,players:{},decks:{}};
  const inAir=(held:object)=>renderToStaticMarkup(createElement(ui.ResourceHand,{resources:{...zero,lumber:2,ore:1},progress:1,cards:["knight"],held:{...flying,...held}}));
  const waiting=inAir({}),coming=inAir({coming:one,comingCards:1}),landed=inAir({mine:zero,cards:[]});
  assert(!waiting.includes('data-hand="ore"')&&!waiting.includes('data-hand="progress"')&&waiting.includes("2 resource cards"),"No gap opens before a card sets off");
  assert(coming.includes('data-hand="ore" data-empty=""')&&coming.includes('data-hand="progress" data-empty=""')&&!coming.includes("Knight"),"Its place is open but empty while it flies");
  assert(!landed.includes("data-empty")&&landed.includes("3 resource cards")&&landed.includes("Knight"),"It is in the hand once it lands");
  const tradeProps={game,me,offerGive:give,offerReceive:receive,setOfferGive:noop,setOfferReceive:noop,counterOfferId:null,act:async()=>true,busy:true,close:noop};
  const trade=renderToStaticMarkup(createElement(ui.TradePanel,tradeProps));
  assert(trade.includes('class="trade-grid" disabled=""'),"Pending exchanges lock quantity inputs");
  const offTurn=renderToStaticMarkup(createElement(ui.TradePanel,{...tradeProps,game:{...game,turnIndex:1}}));
  assert(offTurn.includes("Offer to "+game.players[1].name)&&!offTurn.includes(">Bank<"),"Off your turn you can only ask the active player");
  const offered={...game,offers:[{id:"o1",from:game.me,target:null,give,receive,createdAt:Date.now(),acceptedBy:["ravi"],rejectedBy:["nora"]}]};
  const watched=renderToStaticMarkup(createElement(ui.GameTable,{game:{...offered,me:"someone-else",spectators:[{id:"someone-else",name:"Zed"}]},act:async()=>true,busy:false,clearError:noop,leave:noop}));
  assert(watched.includes("You are watching")&&watched.includes("offer-row")&&!watched.includes("action-bar")&&!watched.includes("offer-actions")&&!watched.includes("offer-take"),"Spectators see offers but have nothing to press");
  const choosing=renderToStaticMarkup(createElement(ui.GameTable,{game:offered,act:async()=>true,busy:false,clearError:noop,leave:noop}));
  const scored=(who:string,status="playing")=>renderToStaticMarkup(createElement(ui.GameTable,{game:{...game,status,players:game.players.map((p:{id:string})=>p.id===who?{...p,victoryCards:1}:p)},act:async()=>true,busy:false,clearError:noop,leave:noop}));
  assert(/points everyone can see, and 1 only you know about[^>]*>3<i>\+1<\/i>/.test(scored(game.me)),"Your hidden points stand apart from the ones others see");
  assert(!scored("ravi").includes("<i>+")&&!scored(game.me,"finished").includes("<i>+"),"Nobody else's show, and at the end they are all counted");
  // The chat button on phones counts what others have said since the chat was last open.
  const line=(id:string,kind:string,playerId?:string)=>({id,at:1,kind,text:"x",playerId}) as any, met=new Set<string>();
  newMessages(met,[line("a","chat","ravi"),line("b","event")],"me");
  const later=[line("b","event"),line("c","chat","ravi"),line("d","chat","me"),line("e","event","ravi"),line("f","chat")];
  assert.equal(newMessages(met,later,"me"),2,"Counts others and spectators, not yourself, events or lines met before");
  assert.equal(newMessages(met,later.slice(2),"me"),0,"The same lines never count twice, even as old ones drop off");
  assert(!choosing.includes("chat-badge"),"Messages from before you sat down are not new");
  assert(/\.chat-badge\{position:absolute/.test(css)&&/\.confirm-dock\{position:absolute/.test(css),"Neither the badge nor the confirm bar moves anything");
  assert(/\.confirm-dock:has\(\.board-confirm\)>:not\(\.board-confirm\)/.test(css),"The turn banner's place on phones shows one thing at a time");
  assert(choosing.includes("Trade with Ravi")&&!choosing.includes("Trade with Nora"),"Only those who accepted can be picked");
  assert(trade.includes("Offer to players")&&trade.includes("Bank")&&trade.indexOf("You get")<trade.indexOf("You give"));
  const counter=renderToStaticMarkup(createElement(ui.TradePanel,{...tradeProps,counterOfferId:game.offers[0].id}));
  assert(counter.includes("Send counteroffer")&&!counter.includes(">Bank<"),"The bank cannot answer a counteroffer");
}finally{try{unlinkSync(compiled);}catch{}}
console.log("UI review passed: 600 client/server draft comparisons, stable hands, bank trades, rendered guide/landing/trade checks.");
