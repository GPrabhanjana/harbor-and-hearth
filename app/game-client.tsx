"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MAP_SIZES, MAP_SHAPES, MAP_SIZE_KEYS, MAP_SHAPE_KEYS, recommendMap, type MapSize, type MapShape } from "@/lib/game";
import { RoomClient, type Connection } from "@/lib/room-client";
import { STARTED } from "@/lib/room-host";
import { createRoom, forgetRoom, joinRoom, newToken, savedRoom, SeatLink, type Entry } from "@/lib/room-seat";
import {useCompactLayout,useAppViewport,useWakeLock} from "./use-mobile";
import {useBoardCamera} from "./use-board-camera";
import {segmentDistance} from "@/lib/board-camera";
import { askedFor, changeTradeQuantity, newMessages, nextOpenOffer, offerRole, offerWait, tradeDraftState, bankDeal, CARD_STAGGER_MS } from "@/lib/ui-state";
import { DICE_MS, SLIDE_MS } from "@/lib/motion";
import { awardsBetween, taps, type AwardChange } from "@/lib/sounds";
import { useTableMotion, without, type Held } from "./table-motion";
import { playSound, useSeaside, useSoundLevel, useSounds } from "./table-sound";
import { CardReveal, PROGRESS_CARDS, ProgressArt, ProgressFace } from "./progress-cards";
import { HomeScene } from "./home-scene";
import { TableLog } from "./table-log";
import { SeaWaves } from "./sea-life";
import { Dialog as AccessibleDialog, Popover as AccessiblePopover } from "radix-ui";
import { Anchor, ArrowDown, ArrowLeftRight as Trade, ArrowRight, ArrowUp, BookOpen, Check, ChevronRight, ChevronsRight, Copy, Crown, DoorOpen, Eye, Flag, Hammer, Hand, Hourglass, Landmark, Layers, Maximize, Menu, MessageCircle, Minus, Pencil, Plus, RotateCcw, Route, Send, Shield, Sparkles, Swords, Timer, Users, Volume2, VolumeX, X } from "lucide-react";
import { applyAction, turnSeconds, AWAY_SECONDS, automaticDiscardLimit, discardLimit, DISCARD_LIMITS, TARGET_POINTS, TURN_TIMERS, OFFER_MS, OFFER_WAIT_MS, foundingCapacity, resolveSeven, createBoard, legalCityVertices, legalRoadEdges, legalSettlementVertices, roadLength, scaledProgressDeck, shuffle, type Board, type GameState, type Inventory, type PublicState, type Resource } from "@/lib/game";

const RESOURCES: Resource[] = ["lumber", "brick", "grain", "wool", "ore"];
const resourceMeta: Record<Resource, { label: string; color: string }> = {
  lumber: { label: "Timber", color: "#32684a" }, brick: { label: "Clay", color: "#a44d38" }, grain: { label: "Grain", color: "#d6a832" }, wool: { label: "Wool", color: "#77a95b" }, ore: { label: "Ore", color: "#68717a" },
};
const terrainClass: Record<string, string> = { lumber: "terrain-lumber", brick: "terrain-brick", grain: "terrain-grain", wool: "terrain-wool", ore: "terrain-ore", desert: "terrain-desert" };
type Session = { code: string; token: string; playerId: string };
type BuildMode = "road" | "settlement" | "city" | null;
const empty = (): Inventory => ({ lumber: 0, brick: 0, grain: 0, wool: 0, ore: 0 });

export default function GameClient() {
  useSounds();
  useAppViewport();
  const [session,setSession]=useState<Session|null>(null),[game,setGame]=useState<PublicState|null>(null),[screen,setScreen]=useState<"home"|"join">("home");
  const [name,setName]=useState(""),[joinCode,setJoinCode]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[toast,setToast]=useState(""),[watchCode,setWatchCode]=useState("");
  const [hostNews,setHostNews]=useState(false);
  const [connection,setConnection]=useState<Connection>("connecting"),[detail,setDetail]=useState(""),[reachable,setReachable]=useState(true),[saved,setSaved]=useState<Session|null>(null);
  const client=useRef<RoomClient|null>(null),linkRef=useRef<SeatLink|null>(null),gameRef=useRef<PublicState|null>(null),entryLock=useRef(false),entryKeys=useRef<Record<string,string>>({});
  useEffect(()=>{
    try{
      const last=localStorage.getItem("harbor-last-session");if(last)setSaved(JSON.parse(last));
      const code=new URLSearchParams(location.search).get("room")?.toUpperCase();
      if(!code)return;
      const raw=localStorage.getItem("harbor-session-"+code);
      if(raw)setSession(JSON.parse(raw));else{setJoinCode(code);setScreen("join");}
    }catch{setError("Your saved seat could not be read. You can join with a room code.");}
  },[]);
  const persist=({session:s,state,link}:Entry)=>{
    try{localStorage.setItem("harbor-session-"+s.code,JSON.stringify(s));localStorage.setItem("harbor-last-session",JSON.stringify(s));}catch{}
    history.replaceState({},"","?room="+s.code);linkRef.current=link;gameRef.current=state;setGame(state);setSaved(s);setSession(s);
  };
  const enter=async(join:boolean)=>{
    if(entryLock.current)return;
    const code=joinCode.replace(/[^A-Z0-9]/gi,"").toUpperCase(),entryStorageKey="harbor-entry-"+code;
    if(join&&code.length!==6)return setError("Room codes have 6 characters.");
    if(!name.trim()){setError("Enter your name.");document.querySelector<HTMLInputElement>('input[name="playerName"]')?.focus();return;}
    const forgetKey=()=>{delete entryKeys.current[code];try{localStorage.removeItem(entryStorageKey);}catch{}};
    entryLock.current=true;setBusy(true);setError("");
    try{
      if(!join){persist(await createRoom(name));return;}
      let seat:Session|null=null,key=entryKeys.current[code];
      try{seat=JSON.parse(localStorage.getItem("harbor-session-"+code)||"null");key||=localStorage.getItem(entryStorageKey)||"";}catch{}
      key||=newToken();
      // Kept until the host answers, so trying again takes the same seat instead of a second one.
      entryKeys.current[code]=key;try{localStorage.setItem(entryStorageKey,key);}catch{}
      persist(await joinRoom(code,name,key,seat,undefined,watchCode===code));forgetKey();setWatchCode("");
    }catch(e){
      const refused=(e as {status?:number}).status;
      if(refused===409)forgetKey();
      // The room is real but the game has begun, so the same button now offers a seat at the side.
      setWatchCode(refused===STARTED?code:"");
      setError(!(e instanceof Error)?"Could not connect":join&&!refused&&!savedRoom(code)?e.message+". Check the code, and that the host has the game open.":e.message);
    }finally{entryLock.current=false;setBusy(false);}
  };
  const forgetSeat=(code:string)=>{
    try{localStorage.removeItem("harbor-session-"+code);if(JSON.parse(localStorage.getItem("harbor-last-session")||"{}").code===code)localStorage.removeItem("harbor-last-session");}catch{}
    forgetRoom(code);setSaved(current=>current?.code===code?null:current);
  };
  useEffect(()=>{
    if(!session)return;
    // A room just created or joined already has its link; a saved one is reopened, here or from the host.
    const link=linkRef.current?.code===session.code?linkRef.current:new SeatLink(session.code);linkRef.current=link;
    const transport=new RoomClient(session,gameRef.current?.code===session.code?gameRef.current:null,{
      state:state=>{if(![...state.players,...(state.spectators||[])].some(p=>p.id===state.me))return;gameRef.current=state;setGame(state);},
      connection:(value,reason)=>{setConnection(value);setDetail(reason);},busy:setBusy,error:setError,
      recovered:type=>{if(type==="leave"){if(gameRef.current?.status==="lobby")forgetSeat(session.code);returnHome();}},
      ended:message=>{forgetSeat(session.code);returnHome();setError(message);}
    },request=>link.send(request));
    link.events={changed:revision=>transport.notify(revision),closed:()=>transport.observer.ended?.("The host closed this room."),reachable:setReachable,moved:mine=>{setHostNews(mine);setReachable(true);void transport.synchronize();}};
    client.current=transport;setConnection("connecting");setDetail("");setReachable(true);
    let cancelled=false,timer:ReturnType<typeof setTimeout>;
    const poll=async()=>{await transport.synchronize();if(!cancelled)timer=setTimeout(poll,transport.connection==="connected"&&!link.hosting?5000:2200);};
    void poll();
    // Back from a locked screen, another app or a Wi-Fi drop: find out at once whether the connection survived.
    const wake=()=>{if(document.hidden)return;link.check();void transport.synchronize();},moved=()=>{link.check(true);void transport.synchronize();};
    window.addEventListener("online",moved);document.addEventListener("visibilitychange",wake);
    return()=>{cancelled=true;clearTimeout(timer);transport.stop();link.close();if(linkRef.current===link)linkRef.current=null;if(client.current===transport)client.current=null;window.removeEventListener("online",moved);document.removeEventListener("visibilitychange",wake);};
  },[session]);
  useEffect(()=>{if(!hostNews)return;const timer=setTimeout(()=>setHostNews(false),8000);return()=>clearTimeout(timer);},[hostNews]);
  // Two players can't replace a host who just vanishes, so ask before closing the page. With more, the others carry on.
  const others=!!game&&game.status!=="finished"&&game.players.filter(p=>p.id!==game.me&&p.connected).length===1;
  useEffect(()=>{
    if(!session||!others||!linkRef.current?.hosting)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();};
    window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);
  },[session,others]);
  useWakeLock(!!session&&!!game&&game.status!=="finished");
  const act=useCallback(async(type:string,data:any={})=>await client.current?.action(type,data)||false,[]);
  const returnHome=()=>{
    client.current?.stop();client.current=null;gameRef.current=null;
    history.replaceState({},"",location.pathname);setSession(null);setGame(null);setHostNews(false);setBusy(false);setError("");setScreen("home");
  };
  const leave=async()=>{
    if(!session)return;
    if(linkRef.current?.hosting){
      // Someone else takes over. With nobody there, leaving the lobby ends the room and leaving a game pauses it.
      const handed=linkRef.current.handOver();
      if(game?.status==="lobby"){if(!handed)linkRef.current.close(true);forgetSeat(session.code);}
      returnHome();return;
    }
    if(!await act("leave"))return;
    if(game?.status==="lobby"||game&&!game.players.some(p=>p.id===game.me))forgetSeat(session.code);
    returnHome();
  };
  const resume=()=>{if(saved){setError("");history.replaceState({},"","?room="+saved.code);setSession(saved);}};

  const connectionNotice=session&&connection!=="connected"?<div className="connection-banner" role="status"><span className="connection-dot"/>{connection==="connecting"?"Connecting…":(detail||"Reconnecting")+" · your seat is saved"}<button onClick={()=>void client.current?.synchronize()}>Retry</button><button onClick={returnHome}>Home</button></div>:session&&hostNews?<div className="connection-banner" role="status"><Anchor size={18}/>You're hosting now. Keep this page open.<button onClick={()=>setHostNews(false)}>OK</button></div>:session&&!reachable?<div className="connection-banner" role="status"><span className="connection-dot"/>New players can't join right now. Reconnecting…</div>:null;
  if(session&&!game)return <LoadingScreen code={session.code} hosting={savedRoom(session.code)!=null} problem={error||(connection==="connecting"?"":detail||"Still looking for the table")} retry={()=>void client.current?.synchronize()} home={returnHome}/>;
  if(!game||!session)return <Landing screen={screen} setScreen={setScreen} name={name} setName={setName} joinCode={joinCode} setJoinCode={setJoinCode} createRoom={()=>enter(false)} joinRoom={()=>enter(true)} busy={busy} error={error} saved={saved} resume={resume} watch={!!watchCode&&watchCode===joinCode}/>;
  const disabled=busy||connection!=="connected";
  return <>{connectionNotice}{game.status==="lobby"?<Lobby game={game} act={act} leave={leave} busy={disabled} error={error} toast={toast} setToast={setToast}/>:<GameTable game={game} act={act} busy={disabled} error={error} clearError={()=>setError("")} leave={leave}/>}</>;
}
/** The island is laid out tile by tile while the table is found. Help appears only if it takes a while. */
function LoadingScreen({code,hosting,problem,retry,home}:{code:string;hosting:boolean;problem:string;retry:()=>void;home:()=>void}){
  const [slow,setSlow]=useState(false);
  useEffect(()=>{const timer=setTimeout(()=>setSlow(true),4000);return()=>clearTimeout(timer);},[]);
  const tiles=(["wool","ore","grain","desert","lumber","brick","wool"] as const).map((terrain,i)=>({terrain,x:i<2?i*76-38:i<5?(i-3)*76:(i-5)*76-38,y:i<2?-66:i<5?0:66,number:[9,5,8,0,4,6,10][i]}));
  return <main className="loading-screen">
    <div className="loading-waves" aria-hidden="true"/>
    <h1 className="loading-title">Hearth <i>&</i> Harbor</h1>
    <svg className="loading-island" viewBox="-190 -150 380 290" aria-hidden="true">
      {["shallows","beach"].map(layer=><g key={layer} className={layer}>{tiles.map((t,i)=><polygon key={i} style={{"--i":i} as any} points={hexPoints(t.x,t.y)}/>)}</g>)}
      {tiles.map((t,i)=><g key={i} className="loading-tile" style={{"--i":i} as any}><polygon points={hexPoints(t.x,t.y)} className={"hex "+terrainClass[t.terrain]}/><TerrainArt terrain={t.terrain} x={t.x} y={t.y-(t.number?15:2)} scale={.62}/>{t.number>0&&<g className={t.number===6||t.number===8?"hot-number":"number-token"}><circle cx={t.x} cy={t.y+17} r="13"/><text x={t.x} y={t.y+22}>{t.number}</text></g>}</g>)}
      <g className="loading-voyage"><g className="harbor-boat"><path className="harbor-hull" d="M-21 5Q0 18 21 5L16 15H-16Z"/><path className="harbor-sail" d="M-2 3V-23L14 1Z"/><line className="harbor-mast" x1="-2" y1="-25" x2="-2" y2="7"/></g></g>
    </svg>
    <section className="loading-plank" role="status"><b>{problem?"Still trying to reach the table":hosting?"Setting the table":"Sailing to your table"}</b><span>{problem?problem+". Your seat is saved.":"Room "+code}</span></section>
    <div className={"loading-actions"+(slow||problem?"":" waiting")}><button className="primary" onClick={retry}><RotateCcw/>Try again</button><button className="secondary" onClick={home}>Main menu</button></div>
  </main>;
}
const hexPoints=(x:number,y:number,size=43.9)=>Array.from({length:6},(_,i)=>{const a=Math.PI/3*i+Math.PI/6;return (x+size*Math.cos(a)).toFixed(1)+","+(y+size*Math.sin(a)).toFixed(1);}).join(" ");
type TableAction = (type: string, data?: any) => Promise<boolean>;
const COSTS = {
  road: { lumber: 1, brick: 1 }, settlement: { lumber: 1, brick: 1, grain: 1, wool: 1 }, city: { grain: 2, ore: 3 }, card: { grain: 1, wool: 1, ore: 1 },
} satisfies Record<string, Partial<Inventory>>;
type Buy = keyof typeof COSTS;
const PIECE_NAMES: Record<Buy, string> = { road: "Road", settlement: "Settlement", city: "City", card: "Progress card" };

/** Why a purchase is not possible right now, in words a new player can act on. Null means go ahead. */
function buyBlocked(game: PublicState, kind: Buy): string | null {
  const me = game.players.find(p => p.id === game.me)!, free = kind === "road" && game.freeRoads > 0;
  if (game.status === "finished") return "The game is over";
  if (game.stage === "setup") return "Place your starting pieces on the board first";
  if (game.players[game.turnIndex]?.id !== game.me) return "Wait for your turn";
  if (Object.keys(game.pendingDiscards || {}).length) return "Waiting for discards";
  if (game.mustMoveRobber) return "Move the raider first";
  if (game.stage !== "action" && !free) return "Roll the dice first";
  if (kind === "card" ? !game.devDeck.length : kind === "road" ? me.roadsLeft < 1 : kind === "city" ? me.citiesLeft < 1 : me.settlementsLeft < 1) return kind === "card" ? "The progress deck is empty" : `You have no ${kind === "city" ? "cities" : kind + "s"} left`;
  const cost: Partial<Inventory> = COSTS[kind], missing = RESOURCES.filter(r => me.resources[r] < (cost[r] || 0));
  if (!free && missing.length) return `${PIECE_NAMES[kind]}: you still need ${missing.map(r => `${cost[r]! - me.resources[r]} ${resourceMeta[r].label}`).join(" and ")}`;
  if (kind === "road" && !legalRoadEdges(game, game.me).length) return "There is no free edge next to your roads";
  if (kind === "settlement" && !legalSettlementVertices(game, game.me, false).length) return "Build more roads first: no free corner is two steps from every settlement";
  if (kind === "city" && !legalCityVertices(game, game.me).length) return "You need a settlement to upgrade";
  return null;
}

function tradeBlocked(game: PublicState): string | null {
  if (game.status === "finished") return "The game is over";
  if (game.stage === "setup") return "Trading opens after everyone has placed their starting pieces";
  if (Object.keys(game.pendingDiscards || {}).length) return "Waiting for discards";
  const active = game.players[game.turnIndex], mine = active?.id === game.me;
  return game.mustMoveRobber ? mine ? "Move the raider first" : `Wait for ${active?.name} to move the raider` : game.stage !== "action" ? mine ? "Roll the dice first, then trade" : `Wait for ${active?.name} to roll, then you can offer a trade` : null;
}

function turnPrompt(game: PublicState, mode: BuildMode, buying: boolean) {
  const active = game.players[game.turnIndex], owed = game.pendingDiscards?.[game.me] || 0;
  if (game.status === "finished") return "Game over";
  if (Object.keys(game.pendingDiscards || {}).length) return owed ? `Choose ${owed} cards to discard` : "Waiting for others to discard";
  if (game.players.every(p => p.away)) return "Everyone is away";
  if (active?.id !== game.me) return active?.away ? "Away, so their turn passes soon" : game.mustMoveRobber ? "Moving the raider" : game.stage === "setup" ? `Placing a ${game.setupPending}` : game.stage === "roll" ? "About to roll" : "Building and trading";
  if (game.mustMoveRobber) return "Pick a tile for the raider";
  if (game.stage === "setup") return game.setupPending === "settlement" ? "Pick a circled corner for your settlement" : "Pick a marked edge for your road";
  if (buying) return "Buy a card?";
  if (mode === "road") return game.freeRoads ? `Pick a marked edge · ${game.freeRoads} free` : "Pick a marked edge for your road";
  if (mode) return mode === "city" ? "Pick a settlement to upgrade" : "Pick a circled corner";
  return game.stage === "roll" ? "Roll to start your turn" : "Build, trade, or end your turn";
}

/** Where the next move is made: on the board above, on the buttons below, or by someone else. */
function turnCue(game: PublicState, mode: BuildMode): "board" | "buttons" | "wait" | "" {
  if (game.status === "finished" || game.pendingDiscards?.[game.me]) return "";
  if (game.players[game.turnIndex]?.id !== game.me || Object.keys(game.pendingDiscards || {}).length) return "wait";
  return game.mustMoveRobber || game.stage === "setup" || mode ? "board" : "buttons";
}

/** Stands in for a hand of cards while someone is only watching. */
const ONLOOKER: PublicState["players"][number] = { id: "", name: "", color: "#2f86b8", joinedAt: 0, lastSeen: 0, connected: true, resources: empty(), devCards: [], playedDev: false, army: 0, victoryCards: 0, roadsLeft: 0, settlementsLeft: 0, citiesLeft: 0, resourceCount: 0, devCardCount: 0 };

function GameTable({ game, act, busy, error = "", clearError, leave, preview = false, resetPreview }: {
  game: PublicState; act: TableAction; busy: boolean; error?: string; clearError: () => void;
  leave: () => void; preview?: boolean; resetPreview?: (shape?: string, size?: string) => void;
}) {
  const [mode, setMode] = useState<BuildMode>(null), [buying, setBuying] = useState(false);
  const compact=useCompactLayout();
  const table=useRef<HTMLElement>(null),layer=useRef<HTMLDivElement>(null);
  const {held,reveal,lit,fresh,roll,settling}=useTableMotion(game,table,layer);
  // The clock runs on the host's time, and with ten seconds to play a few seconds' difference would matter.
  const turnStarted=useMemo(()=>game.turnStartedAt+(game.now?Date.now()-game.now:0),[game]), seconds=turnSeconds(game);

  const [robberChoice,setRobberChoice]=useState<{tile:string;victims:string[]}|null>(null);
  const [panel, setPanel] = useState<"trade" | "cards" | "rules" | null>(null);
  const [menu, setMenu] = useState(false), [social, setSocial] = useState(false);
  const [chatText, setChatText] = useState(""), [notice, setNotice] = useState<{text:string;hint?:boolean}|null>(null);
  const [offerGive, setOfferGive] = useState<Inventory>(empty), [offerReceive, setOfferReceive] = useState<Inventory>(empty);
  const [counterId, setCounterId] = useState<string | null>(null);
  const [discardReceipt, setDiscardReceipt] = useState<Inventory | null>(null);
  const discardLock = useRef(false);
  // On phones the chat is behind a button, so the button says when someone has spoken.
  const met = useRef<Set<string> | null>(null), [unread, setUnread] = useState(0);
  if (!met.current) { met.current = new Set(); newMessages(met.current, game.log, game.me); }
  useEffect(() => { const added = newMessages(met.current!, game.log, game.me); if (social || !compact) setUnread(0); else if (added) setUnread(count => count + added); }, [game.log, social, compact]);
  const [dock, setDock] = useState<HTMLElement | null>(null);
  // Offers carry the host's time. Players' clocks can differ, so count from when this update arrived.
  const skew = useMemo(() => game.now ? Date.now() - game.now : 0, [game]);
  const [openOffer, setOpenOffer] = useState(() => nextOpenOffer([], game, null)), seenOffers = useRef(game.offers);
  useEffect(() => { const before = seenOffers.current; seenOffers.current = game.offers; setOpenOffer(open => nextOpenOffer(before, game, open, panel === "trade")); }, [game.offers]);
  const owed = game.pendingDiscards?.[game.me] || 0;
  const waitingDiscards = Object.keys(game.pendingDiscards || {}).length > 0;
  const discardOpen = owed > 0 && !settling || discardReceipt !== null;
  const clearMode = () => { setMode(null); setBuying(false); };
  useEffect(() => { if (waitingDiscards) { clearMode(); setPanel(null); setMenu(false); } }, [waitingDiscards]);
  const confirmDiscard = async (cards: Inventory) => {
    if (discardLock.current) return false;
    discardLock.current = true;
    try { const ok = await act("discard",{cards}); if (ok) setDiscardReceipt(cards); return ok; }
    finally { discardLock.current = false; }
  };
  const finishDiscard = useCallback(() => { setDiscardReceipt(null); if (preview) void act("previewNextDiscard"); }, [preview,act]);
  const seated = game.players.find(p => p.id === game.me), watching = !seated, me = seated || ONLOOKER, active = game.players[game.turnIndex];
  const myTurn = active?.id === game.me, setup = game.stage === "setup";
  useEffect(() => { clearMode(); setPanel(null); setCounterId(null); }, [game.turnIndex, game.mustMoveRobber, game.settings.mapShape, game.settings.mapSize]);
  useEffect(()=>{setRobberChoice(null);},[game.turnIndex,game.mustMoveRobber]);
  useEffect(()=>{if(myTurn&&game.freeRoads>0)setMode("road");},[myTurn,game.freeRoads]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(null), 2600); return () => clearTimeout(timer); }, [notice]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setPanel(null); setMenu(false); setSocial(false); clearMode(); } };
    window.addEventListener("keydown", escape); return () => window.removeEventListener("keydown", escape);
  }, []);
  const choose = (kind: Buy) => {
    const blocked = buyBlocked(game, kind);
    if (blocked) { setNotice({text:blocked,hint:true}); return; }
    setPanel(null);
    if (kind === "card") { setMode(null); setBuying(now => !now); }
    else { setBuying(false); setMode(current => current === kind ? null : kind); }
  };
  const buyCard = async () => { if (await act("buyDev")) setBuying(false); };
  const noTrade = tradeBlocked(game);
  const startTrade = () => { if (panel !== "trade" && noTrade) { setNotice({text:noTrade,hint:true}); return; } setSocial(false); clearMode(); setCounterId(null); setOfferGive(empty()); setOfferReceive(empty()); setPanel(panel === "trade" ? null : "trade"); };
  // A card in the hand always means "give this": it opens a trade, or adds to the one being written.
  const giveCard = (resource: Resource) => {
    if (panel === "trade") { setOfferGive(current=>changeTradeQuantity(current,resource,1,me.resources,offerReceive)); return; }
    if (noTrade) { setNotice({text:noTrade,hint:true}); return; }
    clearMode(); setCounterId(null); setOfferReceive(empty()); setOfferGive({...empty(),[resource]:1}); setPanel("trade");
  };
  const counterTrade = (offer: PublicState["offers"][number]) => {
    setSocial(false); clearMode(); setOfferGive({...offer.receive}); setOfferReceive({...offer.give});
    setCounterId(offer.id); setPanel("trade"); setOpenOffer(null);
  };
  const move = async (kind: "tile" | "vertex" | "edge", id: string) => {
    if (!myTurn || busy || waitingDiscards) return;
    let action = "", data = {};
    if (game.mustMoveRobber && kind === "tile") {
      const tile=game.board!.tiles.find(t=>t.id===id)!;
      const victims=[...new Set(game.buildings.filter(b=>tile.vertices.includes(b.vertex)&&b.owner!==game.me&&game.players.find(p=>p.id===b.owner)!.resourceCount>0&&(!game.settings.friendlyRobber||scoreOf(game,b.owner)>2)).map(b=>b.owner))];
      if(victims.length>1){setRobberChoice({tile:id,victims});return;}
      action="moveRobber";data={tile:id,victim:victims[0]};
    }
    else if (kind === "edge" && (mode === "road" || setup && game.setupPending === "road")) { action = "buildRoad"; data = {edge:id}; }
    else if (kind === "vertex" && (mode === "settlement" || setup && game.setupPending === "settlement")) { action = "buildSettlement"; data = {vertex:id}; }
    else if (kind === "vertex" && mode === "city") { action = "buildCity"; data = {vertex:id}; }
    if (action && await act(action, data)) setMode(action==="buildRoad"&&game.freeRoads>1?"road":null);
  };
  const sendChat = async () => { const draft = chatText, value = draft.trim(); if (value && await act("chat", {text:value})) setChatText(current => current === draft ? "" : current); };
  const copyInvite = async () => { try { await navigator.clipboard.writeText(location.href); setNotice({text:"Invite link copied"}); } catch { setNotice({text:`Room code: ${game.code}`}); } };
  const canRoll = myTurn && game.stage === "roll" && !game.mustMoveRobber && !game.freeRoads;
  const canEnd = myTurn && game.stage === "action" && !game.mustMoveRobber && !waitingDiscards;
  // Seats follow the order of turns, starting with the player after you, so you are always last: nearest your own hand.
  const seat = game.players.findIndex(p=>p.id===game.me), seats = [...game.players.slice(seat+1),...game.players.slice(0,seat+1)];
  const players = <PlayerSeats game={game} seats={seats} held={held} offers={compact} open={openOffer} show={setOpenOffer}/>, bank = <BankRow game={game}/>;
  const chat = <section className="table-chat" aria-label="Game log and chat"><TableLog game={game}/><form className="table-compose" onSubmit={e => { e.preventDefault(); sendChat(); }}><input aria-label="Table chat" value={chatText} onChange={e => setChatText(e.target.value)} placeholder="Say something…" maxLength={220}/><button aria-label="Send message" disabled={!chatText.trim() || busy}><Send/></button></form></section>;
  const trading = panel === "trade" && !discardOpen && !watching, spectators = game.spectators || [];
  const selecting = !!mode && !(game.freeRoads > 0);
  const cue = settling ? "" : turnCue(game,mode), prompt = turnPrompt(game,mode,buying);
  const clock = seconds > 0 && !waitingDiscards && <TurnTimer started={turnStarted} seconds={seconds}/>;
  // On phones whatever has to be answered takes the place of the turn banner, so it never lies over the island.
  const inDock = (what: ReactNode) => compact && dock ? createPortal(what, dock) : what;
  const awayNotice = me.away && game.status === "playing" && <div className="away-notice" role="status"><Hourglass/><span><b>You are marked away</b><small>Your turns pass after {AWAY_SECONDS} seconds.</small></span><button disabled={busy} onClick={() => void act("back")}>I'm back</button></div>;
  return <main ref={table} className={`table-shell ${trading ? "is-trading" : ""} ${watching ? "is-watching" : ""}`} style={{"--me":me.color} as any}>
    <div className="table-sea" inert={discardOpen}>
      <SeaWaves/>
      <BoardView board={game.board!} game={game} onSelect={move} interactive={myTurn && !settling && !waitingDiscards && !busy && game.status === "playing"} buildMode={mode} lit={lit} fresh={fresh} dock={dock} clock={clock}/>
      <TradeOffers game={game} act={act} busy={busy} onCounter={counterTrade} compact={compact} skew={skew} open={openOffer} show={setOpenOffer} dock={buying || selecting || game.mustMoveRobber ? null : dock} clock={clock}/>
      <DiceTray dice={game.dice} latest={game.lastRoll?.dice||game.dice} roll={roll}/>
      {inDock(awayNotice)}
    </div>
    <AccessiblePopover.Root open={menu} onOpenChange={setMenu}>
    <nav className="table-tools" aria-label="Table" inert={discardOpen}>
      <AccessiblePopover.Trigger asChild><button className="round-control" aria-label="Game menu" title="Menu"><Menu/></button></AccessiblePopover.Trigger>
      <button className="round-control table-help" aria-label="How to play" title="How to play" onClick={() => setPanel("rules")}><BookOpen/></button>
      {preview ? <span className="preview-badge">Practice</span> : <button className="invite-control" title="Copy invite link" onClick={() => void copyInvite()}><span>{game.code}</span><Copy/></button>}
      {!compact && spectators.length > 0 && <span className="watcher-count" title={`Watching: ${spectators.map(s=>s.name).join(", ")}`} aria-label={`${spectators.length} watching: ${spectators.map(s=>s.name).join(", ")}`}><Eye/>{spectators.length}</span>}
    </nav>
    <AccessiblePopover.Portal><AccessiblePopover.Content className="table-menu popover-menu" side="bottom" align="start" sideOffset={8} collisionPadding={12} aria-label="Game menu" onCloseAutoFocus={event=>{if(panel)event.preventDefault();}}>
      {preview && <><label>Island<select aria-label="Preview island shape" value={game.settings.mapShape} onChange={e => resetPreview?.(e.target.value, game.settings.mapSize)}>{MAP_SHAPE_KEYS.map(s=><option key={s} value={s}>{MAP_SHAPES[s].label}</option>)}</select></label><label>Size<select aria-label="Preview island size" value={game.settings.mapSize} onChange={e => resetPreview?.(game.settings.mapShape, e.target.value)}>{MAP_SIZE_KEYS.map(s=><option key={s} value={s}>{MAP_SIZES[s].label} · {MAP_SIZES[s].tiles} · {MAP_SIZES[s].players}p</option>)}</select></label><button disabled={waitingDiscards} onClick={() => { void act("previewSeven"); setMenu(false); }}><Layers/>Try a seven</button><button onClick={() => { resetPreview?.(game.settings.mapShape, game.settings.mapSize); setMenu(false); }}><RotateCcw/>Reset practice</button></>}
      {compact && !preview && <button onClick={() => { setMenu(false); void copyInvite(); }}><Copy/>Copy invite · {game.code}</button>}
      <SoundControl/>
      {spectators.length > 0 && <p className="menu-watchers"><Eye/><span>Watching: {spectators.map(s=>s.name).join(", ")}</span></p>}
      <button onClick={() => { setPanel("rules"); setMenu(false); }}><BookOpen/>How to play</button><button onClick={leave}><DoorOpen/>{preview ? "Main menu" : watching ? "Stop watching" : "Leave table"}</button>
    </AccessiblePopover.Content></AccessiblePopover.Portal>
    </AccessiblePopover.Root>
    {compact ? <header className="table-top" inert={discardOpen}>{bank}<button className="round-control social-toggle" aria-label={unread ? `Log and chat, ${unread} new ${unread === 1 ? "message" : "messages"}` : "Log and chat"} title="Log and chat" aria-expanded={social} onClick={() => setSocial(!social)}><MessageCircle/><span className="sr-only" role="status">{unread > 0 && `${unread} new chat ${unread === 1 ? "message" : "messages"}`}</span>{unread > 0 && <b className="chat-badge" key={unread} aria-hidden="true">{unread > 9 ? "9+" : unread}</b>}</button>{players}</header>
      : <aside className="table-side" aria-label="Log, bank and players" inert={discardOpen}>{chat}{bank}{players}</aside>}
    <footer className="table-tray" inert={discardOpen}>
      {trading && <TradePanel game={game} me={me} skew={skew} offerGive={offerGive} offerReceive={offerReceive} setOfferGive={setOfferGive} setOfferReceive={setOfferReceive} counterOfferId={counterId} act={async(type:string,data:any)=>{const ok=await act(type,data);if(ok&&type==="offerTrade")setNotice({text:myTurn?"Offer sent to the table":`Offer sent to ${active?.name}`});return ok;}} busy={busy} close={()=>setPanel(current=>current==="trade"?null:current)}/>}
      <div className={`turn-ribbon ${myTurn ? "mine" : ""}`} key={active?.id} style={{"--player":active?.color} as any}>
        <span className={`turn-cue ${cue || "none"}`} key={prompt} aria-hidden="true">{cue==="board"?<ArrowUp/>:cue==="buttons"?<ArrowDown/>:<Hourglass/>}</span>
        <span className="turn-text" role="status"><b>{myTurn ? "Your turn" : `${active?.name}'s turn`}</b><small>{prompt}</small></span>
        {buying && <button className="ribbon-yes" data-own-sound disabled={busy} onClick={buyCard} aria-label="Buy the progress card"><Check/>Buy</button>}
        {(buying || selecting) && <button className="ribbon-no" onClick={clearMode} aria-label="Cancel"><X/>Cancel</button>}
        {seconds > 0 && !waitingDiscards && <TurnTimer started={turnStarted} seconds={seconds}/>}
      </div>
      <div className="confirm-dock" ref={setDock}/>
      {watching ? <div className="watch-bar"><Eye/><span><b>You are watching</b><small>Everyone's cards stay hidden. You can chat.</small></span><button className="secondary" onClick={leave}><DoorOpen/>Leave</button></div> : <>
      <ResourceHand limit={discardLimit(game)} key={game.me} resources={me.resources} held={held} progress={me.devCardCount} cards={[...me.devCards,...Array(me.victoryCards).fill("victory")]} onTrade={giveCard} onProgress={()=>{clearMode();setPanel("cards");}}/>
      <div className="action-bar" role="group" aria-label="Actions">
        <button className={`action-button action-trade ${trading ? "selected" : ""}`} aria-label={noTrade?"Trade, unavailable: "+noTrade:"Trade"} data-tip={noTrade||(myTurn?"Trade with players or the bank":`Offer ${active?.name} a trade`)} aria-disabled={!!noTrade&&!trading} aria-pressed={trading} onClick={startTrade}><span className="action-icon"><Trade/></span><b>Trade</b></button>
        <ActionButton kind="card" game={game} icon={<ProgressIcon/>} label="Card" stock={game.devDeck.length} active={buying} onClick={()=>choose("card")}/>
        <ActionButton kind="road" game={game} icon={<PieceIcon kind="road"/>} label="Road" stock={me.roadsLeft} active={mode === "road" || myTurn && setup && game.setupPending === "road"} onClick={()=>choose("road")}/>
        <ActionButton kind="settlement" game={game} icon={<PieceIcon kind="settlement"/>} label="Settlement" stock={me.settlementsLeft} active={mode === "settlement" || myTurn && setup && game.setupPending === "settlement"} onClick={()=>choose("settlement")}/>
        <ActionButton kind="city" game={game} icon={<PieceIcon kind="city"/>} label="City" stock={me.citiesLeft} active={mode === "city"} onClick={()=>choose("city")}/>
        <button className={`turn-button ${canRoll ? "roll" : ""}`} data-own-sound={canRoll || undefined} disabled={busy || !(canRoll || canEnd)} aria-label={canRoll ? "Roll the dice" : "End turn"} onClick={() => { clearMode(); void act(canRoll ? "roll" : "endTurn"); }}>{canRoll ? <span className="roll-dice" aria-hidden="true"><KenneyDie n={5}/><KenneyDie n={3}/></span> : <ChevronsRight/>}<b>{canRoll ? "Roll dice" : "End turn"}</b></button>
      </div></>}
    </footer>
    <div className="flight-layer" ref={layer} aria-hidden="true">
      {RESOURCES.map(r=><span key={r} data-flight={r} className={`flight-card ${r}`}><ResourceGlyph resource={r}/></span>)}
      <span data-flight="hidden" className="flight-card card-back"><Anchor/></span><span data-flight="progress" className="flight-card progress-card"><Sparkles/></span>
      {(["road","settlement","city"] as const).map(kind=><span key={kind} data-flight={kind} className="flight-piece"><PieceIcon kind={kind}/></span>)}
    </div>
    <CardNews game={game}/>
    <CardReveal shown={reveal}/>
    {compact && <AccessibleDialog.Root open={social && !discardOpen} onOpenChange={setSocial}><AccessibleDialog.Portal><AccessibleDialog.Overlay className="mobile-sheet-backdrop"/><AccessibleDialog.Content className="mobile-social-sheet" aria-describedby={undefined} onCloseAutoFocus={event=>{event.preventDefault();document.querySelector<HTMLButtonElement>(".social-toggle")?.focus();}}><header><AccessibleDialog.Title>Log and chat</AccessibleDialog.Title><button className="round-control social-close" aria-label="Close log and chat" onClick={() => setSocial(false)}><X/></button></header>{chat}</AccessibleDialog.Content></AccessibleDialog.Portal></AccessibleDialog.Root>}
    {discardOpen && <DiscardDialog key={game.me} playerName={me.name} resources={me.resources} limit={discardLimit(game)} required={owed} receipt={discardReceipt} busy={busy} confirm={confirmDiscard} finished={finishDiscard} clock={game.settings.turnTimer} started={turnStarted}/>}
    {panel === "cards" && !discardOpen && <CardsPanel me={{...me,devCards:without(me.devCards,held.cards),newDevCards:without(me.newDevCards||[],held.cards),victoryCards:Math.max(0,me.victoryCards-held.cards.filter(card=>card==="victory").length)}} game={game} act={act} busy={busy} close={() => setPanel(null)}/>}
    {robberChoice && game.mustMoveRobber && <Panel title="Take a card from…" icon={<Shield/>} close={()=>setRobberChoice(null)}><div className="victim-options">{robberChoice.victims.map(id=>{const p=game.players.find(p=>p.id===id)!;return <button key={id} data-own-sound disabled={busy} onClick={async()=>{if(await act("moveRobber",{tile:robberChoice.tile,victim:id}))setRobberChoice(null);}}><span className="avatar" style={{background:p.color}}>{p.name[0]}</span><b>{p.name}</b><Layers/>{p.resourceCount}<ChevronRight/></button>;})}</div></Panel>}
    {panel === "rules" && !discardOpen && <RulesPanel game={game} close={() => setPanel(null)}/>}
    {game.status === "finished" && <div className="winner-card"><Crown/><h2>{game.players.find(p => p.id === game.winnerId)?.name} wins!</h2><p>{scoreOf(game, game.winnerId!)} points</p><button className="primary" onClick={leave}>Back to menu</button></div>}
    {(error || notice) && <div className={`table-toast ${error ? "error" : notice?.hint ? "hint" : ""}`} role={error ? "alert" : "status"}>{error ? <X/> : notice?.hint ? <Hand/> : <Check/>}<span>{error || notice?.text}</span><button aria-label="Dismiss notification" onClick={() => { clearError(); setNotice(null); }}><X/></button></div>}
  </main>;
}

/** A speaker to silence the game and a slider for how loud it is. Letting go of the slider is itself a click, so it can be heard. */
function SoundControl() {
  const { audible, volume, toggle, setVolume } = useSoundLevel();
  return <div className="sound-control" role="group" aria-label="Sound">
    <button data-sound-toggle aria-label="Sound" aria-pressed={audible} title={audible ? "Turn sound off" : "Turn sound on"} onClick={toggle}>{audible ? <Volume2/> : <VolumeX/>}</button>
    <input type="range" min={0} max={100} step={5} aria-label="Sound volume" value={audible ? Math.round(volume * 100) : 0} onChange={event => setVolume(Number(event.target.value) / 100)}/>
  </div>;
}
/** On phones a player's offer hangs on their seat, so any number of offers leaves the island clear. */
function PlayerSeats({game,seats,held,offers,open,show}:{game:PublicState;seats:PublicState["players"];held:Held;offers:boolean;open:string|null;show:(offer:string|null)=>void}) {
  const roads=useMemo(()=>Object.fromEntries(game.players.map(p=>[p.id,roadLength(game,p.id)])),[game]);
  const active=game.players[game.turnIndex],limit=discardLimit(game);
  return <div className="table-players" data-count={seats.length}>{seats.map(p=>{
    const cards=Math.max(0,p.resourceCount-(held.players[p.id]||0)), progress=Math.max(0,p.devCardCount-(held.decks[p.id]||0)), secret=game.status==="finished"?0:p.victoryCards, points=scoreOf(game,p.id)-secret, mine=p.id===game.me?Math.max(0,secret-held.cards.filter(card=>card==="victory").length):0, discard=game.pendingDiscards?.[p.id], offer=offers?game.offers.find(o=>o.from===p.id):undefined;
    const score=mine?`${points} points everyone can see, and ${mine} only you know about, of ${game.settings.targetPoints}`:`${points} of ${game.settings.targetPoints} points`;
    return <div className={`table-player ${p.id===active?.id?"current":""} ${p.id===game.me?"me":""} ${p.away?"away":""}`} key={p.id} data-player={p.id} style={{"--player":p.color} as any}>
      <span className="player-badge"><span className="avatar" style={{background:p.color}}>{p.name[0]}<i className={p.connected?"online":"offline"}/></span><b className="player-points" title={score} aria-label={score}>{points}{mine>0&&<i>+{mine}</i>}</b></span>
      <div className="player-info"><strong><span>{p.name}</span>{p.id===game.me&&<small>you</small>}{p.away&&<small className="away-tag">Away</small>}</strong>
        {discard?<span className="player-discarding"><Layers/>Discarding {discard}</span>:<span className="player-stats">
          <i className={cards>limit?"stat risk":"stat"} title={cards>limit?`${cards} resource cards: a 7 costs half`:`${cards} resource cards`} aria-label={`${cards} resource cards`}><Layers/>{cards}</i>
          <i className="stat" title={`${progress} progress cards`} aria-label={`${progress} progress cards`}><Sparkles/>{progress}</i>
          <i className={`stat award ${game.largestArmyOwner===p.id?"held":""}`} title={`${p.army} knights played${game.largestArmyOwner===p.id?", largest army +2":""}`} aria-label={`${p.army} knights played${game.largestArmyOwner===p.id?", largest army":""}`}><Swords/>{p.army}</i>
          <i className={`stat award ${game.longestRoadOwner===p.id?"held":""}`} title={`Longest route ${roads[p.id]}${game.longestRoadOwner===p.id?", longest road +2":""}`} aria-label={`Longest route ${roads[p.id]}${game.longestRoadOwner===p.id?", longest road":""}`}><Route/>{roads[p.id]}</i>
        </span>}
      </div>
      {offer&&<SeatOffer key={offer.id} game={game} offer={offer} open={open===offer.id} show={show}/>}
    </div>;
  })}</div>;
}

const OFFER_ROLES = { mine: "waiting for answers", taken: "accepted, choose who to trade with", ask: "waiting for your answer", short: "you do not have those cards", yes: "you accepted", no: "you declined", look: "for another player" };
const roleMark = (role: ReturnType<typeof offerRole>) => role === "yes" || role === "taken" ? <Check/> : role === "no" ? <X/> : <Trade/>;
function SeatOffer({game,offer,open,show}:{game:PublicState;offer:PublicState["offers"][number];open:boolean;show:(offer:string|null)=>void}) {
  const role=offerRole(game,offer), from=game.players.find(p=>p.id===offer.from)!;
  return <button className={`seat-offer ${role}`} aria-expanded={open} aria-label={`${offer.from===game.me?"Your offer":`Offer from ${from.name}`}: ${OFFER_ROLES[role]}`} onClick={()=>show(open?null:offer.id)}><i>{roleMark(role)}</i></button>;
}

function BankRow({game}:{game:PublicState}) {
  return <div className="bank-row" role="group" aria-label="Bank"><span className="bank-label"><Landmark/><small>Bank</small></span>{RESOURCES.map(r=><span key={r} className={`bank-card ${r}`} data-bank={r} title={`${game.bank[r]} ${resourceMeta[r].label} left in the bank`} aria-label={`${game.bank[r]} ${resourceMeta[r].label} left`}><ResourceGlyph resource={r}/><b>{game.bank[r]}</b></span>)}<span className="bank-card progress-card" data-bank="progress" title={`${game.devDeck.length} progress cards left`} aria-label={`${game.devDeck.length} progress cards left`}><Sparkles/><b>{game.devDeck.length}</b></span></div>;
}

/** Spoken for screen readers, and shown as plain text when motion is turned off. */
function CardNews({game}:{game:PublicState}) {
  const event=(game.resourceEvents||[]).filter(item=>item.playerId===game.me).at(-1), first=useRef(event?.id);
  const [shown,setShown]=useState("");
  useEffect(()=>{
    if(!event||event.id===first.current)return;
    first.current=event.id;
    setShown(RESOURCES.filter(r=>event.changes[r]).map(r=>`${event.changes[r]>0?"+":"−"}${Math.abs(event.changes[r])} ${resourceMeta[r].label}`).concat(event.progress?[`${event.progress>0?"+":"−"}1 progress card`]:[]).join(", "));
    const timer=setTimeout(()=>setShown(""),3000);return()=>clearTimeout(timer);
  },[event?.id]);
  return <div className={`card-news ${shown?"shown":""}`} role="status">{shown}</div>;
}
function ProgressIcon(){return <svg viewBox="0 0 40 40" className="build-piece" aria-hidden="true"><rect x="13" y="4" width="20" height="28" rx="4" fill="#5d3b87" stroke="#fff4d7" strokeWidth="2" transform="rotate(10 23 18)"/><rect x="7" y="7" width="20" height="28" rx="4" fill="#8a5cc0" stroke="#fff4d7" strokeWidth="2"/><path d="m17 13 2.4 5.2 5.6.6-4.200 3.800 1.200 5.600L17 25.400l-5 2.800 1.200-5.600L9 18.800l5.600-.6Z" fill="#ffd95e"/></svg>;}

// Drawn like the pieces on the board: the player's colour inside, one dark line around it, so every colour reads on every button.
function PieceIcon({kind,color}: {kind: "road" | "settlement" | "city";color?:string}) {
  return <svg viewBox="0 0 40 40" className="piece-icon" style={{color}} aria-hidden="true">{kind === "road" ? <><path d="M6 27.5 30 10l6 8.5L12 36Z"/><path className="road-sheen" d="m12 27.5 17-12.5"/></> : kind === "settlement" ? <><path d="M6 17h28v17H6Z"/><path d="M3 20 20 5l17 15Z"/><path className="piece-door" d="M17 34V25h7v9Z"/></> : <><path d="M23 10h12v24H23Z"/><path d="m21 10 8-8 8 8Z"/><path d="M4 19 15 9l11 10v15H4Z"/><path className="piece-door" d="M12 34V24h6v10ZM29 16h4v5h-4Z"/></>}</svg>;
}

function Landing({ screen, setScreen, name, setName, joinCode, setJoinCode, createRoom, joinRoom, busy, error, saved, resume, watch }: any) {
  const sound = useSoundLevel(); useSeaside();
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    if (screen === "home") return;
    const previous = document.activeElement as HTMLElement;
    const root = dialog.current;
    root?.querySelector<HTMLInputElement>("input")?.focus();
    const trap = (event:KeyboardEvent) => {
      if (event.key === "Escape") { setScreen("home"); return; }
      if (event.key !== "Tab" || !root) return;
      const controls = [...root.querySelectorAll<HTMLElement>('button:not([disabled]),input,select,a[href]')];
      const index = controls.indexOf(document.activeElement as HTMLElement);
      if (event.shiftKey && index <= 0) { event.preventDefault(); controls.at(-1)?.focus(); }
      else if (!event.shiftKey && (index < 0 || index === controls.length - 1)) { event.preventDefault(); controls[0]?.focus(); }
    };
    document.addEventListener("keydown",trap);
    return () => { document.removeEventListener("keydown",trap); previous?.focus(); };
  },[screen]);
  return <main className="title-screen">
    <HomeScene/>
    <section className="title-content" inert={screen !== "home"}>
      <button className="round-control title-sound" data-sound-toggle aria-label="Sound" aria-pressed={sound.audible} title={sound.audible ? "Turn sound off" : "Turn sound on"} onClick={sound.toggle}>{sound.audible ? <Volume2/> : <VolumeX/>}</button>
      <header className="game-title"><h1>Hearth <i>&</i> <span>Harbor</span></h1></header>
      <nav className="title-actions" aria-label="Main menu">
        <label className="menu-name"><Users aria-hidden="true"/><input name="playerName" aria-label="Your name" placeholder="Your name" autoComplete="nickname" value={name||""} maxLength={20} disabled={busy} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!busy){e.preventDefault();void createRoom();}}}/></label>
        {saved&&<button className="menu-resume" onClick={resume}><RotateCcw/><span>Resume game<small>{saved.code}</small></span><ChevronRight/></button>}
        <button className="menu-play host" disabled={busy} onClick={()=>void createRoom()}><span className="menu-action-icon"><Anchor/></span><span>{busy&&screen==="home"?"Setting the table…":"Create room"}</span><ChevronRight/></button>
        <button className="menu-play join" disabled={busy} onClick={() => setScreen("join")}><span className="menu-action-icon"><Users/></span><span>Join with code</span><ChevronRight/></button>
        <a className="menu-practice" href="/board-preview/"><BookOpen/><span>Practice</span><ArrowRight/></a>
      </nav>

      {screen==="home"&&error&&<p className="menu-error" role="alert">{error}</p>}
    </section>
    <footer className="title-footer" inert={screen!=="home"}><span>Built by <a href="https://gprabhanjana.netlify.app" target="_blank" rel="noopener noreferrer">prabhanjana</a></span><a href="/how-to-play/">How to play</a></footer>
    {screen === "join" && <div className="modal-backdrop"><section ref={dialog} className="welcome-card" role="dialog" aria-modal="true" aria-labelledby="welcome-title"><form onSubmit={event=>{event.preventDefault();if(!busy)void joinRoom();}}><button type="button" className="modal-x" onClick={()=>setScreen("home")} aria-label="Close"><X/></button><h2 id="welcome-title">Join room</h2><label>Your name<input name="playerName" autoFocus value={name} maxLength={20} autoComplete="nickname" onChange={e=>setName(e.target.value)} placeholder="Name"/></label><label>Six-character code<input className="code-input" value={joinCode} maxLength={6} onChange={e=>setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,""))} placeholder="H3ARTH"/></label>{error&&<p className={watch?"form-note":"form-error"} role="alert">{error}</p>}<button className="primary full" disabled={busy} type="submit">{busy?"Connecting…":watch?"Watch game":"Join room"}{watch?<Eye/>:<ArrowRight/>}</button></form></section></div>}
  </main>;
}

/** The real deck, freshly shuffled, less the knights already played or in hand. */
function practiceDeck(players: PublicState["players"]) {
  const deck = scaledProgressDeck(players.length);
  for (const card of players.flatMap(p => [...p.devCards, ...Array(p.army).fill("knight")])) deck.splice(deck.indexOf(card), 1);
  return shuffle(deck, String(Math.random()));
}
function makePreview(shape = "classic", size = "standard"): PublicState {
    const board = createBoard(size as any, "HARBOR-SHOWCASE", "balanced", shape as any), now = Date.now();
    const players = [
      { id:"maya", name:"Maya", color:"#f15b4a", joinedAt:now, lastSeen:now, connected:true, resources:{ lumber:3, brick:2, grain:3, wool:1, ore:3 }, devCards:["knight"], playedDev:false, army:1, victoryCards:0, roadsLeft:11, settlementsLeft:3, citiesLeft:3, resourceCount:12, devCardCount:1 },
      { id:"ravi", name:"Ravi", color:"#40a6d9", joinedAt:now, lastSeen:now, connected:true, resources:{lumber:3,brick:3,grain:3,wool:3,ore:3}, devCards:[], playedDev:false, army:0, victoryCards:0, roadsLeft:12, settlementsLeft:3, citiesLeft:4, resourceCount:15, devCardCount:0 },
      { id:"nora", name:"Nora", color:"#f6bd45", joinedAt:now, lastSeen:now, connected:true, resources:{lumber:3,brick:3,grain:3,wool:3,ore:3}, devCards:[], playedDev:false, army:2, victoryCards:0, roadsLeft:12, settlementsLeft:3, citiesLeft:4, resourceCount:15, devCardCount:0 },
    ];
    const spots = [board.vertices[2], board.vertices[Math.min(17,board.vertices.length-1)], board.vertices[Math.min(31,board.vertices.length-2)], board.vertices[Math.min(39,board.vertices.length-3)], board.vertices[Math.min(46,board.vertices.length-4)], board.vertices[8]];
    return { code:"LOOK42", ownerId:"maya", status:"playing", createdAt:now, updatedAt:now, players, settings:{ maxPlayers:4, mapSize:size as any, mapStyle:"balanced", mapShape:shape as any, targetPoints:10, turnTimer:0, friendlyRobber:false }, board,
      buildings:[{vertex:spots[0].id,owner:"maya",kind:"city"},{vertex:spots[1].id,owner:"maya",kind:"settlement"},{vertex:spots[2].id,owner:"ravi",kind:"settlement"},{vertex:spots[3].id,owner:"ravi",kind:"settlement"},{vertex:spots[4].id,owner:"nora",kind:"city"},{vertex:spots[5].id,owner:"nora",kind:"settlement"}],
      roads:[{edge:spots[0].edges[0],owner:"maya"},{edge:spots[0].edges[1],owner:"maya"},{edge:spots[1].edges[0],owner:"maya"},{edge:spots[2].edges[0],owner:"ravi"},{edge:spots[2].edges[1],owner:"ravi"},{edge:spots[4].edges[0],owner:"nora"}],
      robberTile:board.tiles.find(t=>t.terrain==="desert")!.id, turnIndex:0, stage:"action", setupOrder:[], setupIndex:0, setupPending:"settlement", lastSetupVertex:null, dice:[3,5], mustMoveRobber:false, freeRoads:0, turnStartedAt:now,
      bank:{lumber:14,brick:15,grain:13,wool:15,ore:16}, devDeck:practiceDeck(players), offers:[{id:"practice-offer",from:"ravi",target:"maya",give:{...empty(),wool:1},receive:{...empty(),lumber:1},createdAt:now,rejectedBy:[]}], longestRoadOwner:null, largestArmyOwner:null, winnerId:null,
      log:[{id:"1",at:now-3000,kind:"event",text:"Maya rolled 8."},{id:"2",at:now-2000,kind:"event",text:"Maya +2 cards - Ravi +1 card - Nora +0 cards"},{id:"3",at:now-1000,kind:"chat",text:"Anyone trading wool?",playerId:"ravi"}], me:"maya", revision:1 };
}
export function BoardShowcase() {
  useAppViewport(); useSounds();
  const [game, setGame] = useState<PublicState>(() => makePreview());
  const [error, setError] = useState("");
  const gameRef = useRef(game);
  const reset = (shape = "classic", size = "standard") => { const next = makePreview(shape,size); gameRef.current=next; setGame(next); setError(""); };
  // Nobody else is here to answer, so the other two do: yes if they have the cards.
  const answers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => { const pending = answers; return () => pending.current.forEach(clearTimeout); }, []);
  const answerFor = (id: string) => {
    answers.current.forEach(clearTimeout);
    answers.current = gameRef.current.players.filter(p => p.id !== gameRef.current.me).map((p, i) => setTimeout(() => {
      const next = structuredClone(gameRef.current), offer = next.offers.find(o => o.id === id);
      if (!offer || offer.target && offer.target !== p.id) return;
      try { applyAction(next as unknown as GameState, p.id, RESOURCES.every(r => p.resources[r] >= offer.receive[r]) ? "acceptTrade" : "rejectTrade", { offer: id }); } catch { return; }
      next.revision++; gameRef.current = next; setGame(next);
    }, 1400 + i * 1300));
  };
  const act: TableAction = async (type, data = {}) => {
    try {
      const next = structuredClone(gameRef.current);
      if (type === "previewSeven") {
        if (Object.keys(next.pendingDiscards || {}).length) return false;
        next.dice = [3,4]; next.lastRoll = { count: (next.lastRoll?.count || 0) + 1, dice: [3,4] }; next.stage = "action"; resolveSeven(next as unknown as GameState);
      } else if (type !== "previewNextDiscard") applyAction(next as unknown as GameState, next.me, type, data);
      if (type === "previewNextDiscard" || type === "previewSeven" || type === "roll") next.me = next.pendingDiscards?.[next.me] ? next.me : Object.keys(next.pendingDiscards || {})[0] || next.players[next.turnIndex].id;
      if (type === "endTurn") next.me = next.players[next.turnIndex].id;
      next.players.forEach(p => { p.resourceCount=RESOURCES.reduce((n,r)=>n+p.resources[r],0); p.devCardCount=p.devCards.length+p.victoryCards; });
      next.revision++; gameRef.current=next; setGame(next); setError("");
      if (type === "offerTrade") answerFor(next.offers.at(-1)!.id);
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : "Move unavailable"); return false; }
  };
  return <GameTable key={game.createdAt} game={game} act={act} busy={false} error={error} clearError={() => setError("")} leave={() => { location.href="/"; }} preview resetPreview={reset}/>;
}

function Lobby({ game, act, leave, busy, error, toast, setToast }: any) {
  const owner = game.ownerId === game.me, host = game.players.find((p: any) => p.id === game.ownerId);
  const [tab, setTab] = useState<"players" | "settings">("players");
  const previewBoard=useMemo(()=>createBoard(game.settings.mapSize,game.code,game.settings.mapStyle||"balanced",game.settings.mapShape||"classic"),[game.settings.mapSize,game.code,game.settings.mapStyle,game.settings.mapShape]);
  const coastal = Boolean(game.settings.coastalStarts), startingSpots = foundingCapacity(previewBoard, [], coastal);
  const fitsSetup = startingSpots >= game.players.length * 2;
  const copy = async () => { try{await navigator.clipboard.writeText(location.href);setToast("Invite link copied");}catch{setToast("Room code: "+game.code);}setTimeout(()=>setToast(""),2200); };
  return <main className="lobby-page"><header><div className="brand"><Logo /><span>Hearth <i>&</i> Harbor</span></div><button className="quiet danger" onClick={leave}><DoorOpen /> Leave room</button></header><section className="lobby-wrap" data-tab={tab}><div className="lobby-tabs" role="group" aria-label="Show"><button type="button" aria-pressed={tab==="players"} onClick={()=>setTab("players")}><Users/>Players {game.players.length}/8</button><button type="button" aria-pressed={tab==="settings"} onClick={()=>setTab("settings")}><Landmark/>Settings</button></div><div className="lobby-main"><h1>Lobby</h1><p className="sub">{owner?"Share the code. Keep this tab open to host.":"Share the code to invite players."}</p><button className="invite-code" onClick={copy}><span>ROOM CODE</span><b>{game.code}</b><Copy /></button><div className="seat-grid">{Array.from({ length: 8 }).map((_, i) => { const p = game.players[i]; return p ? <div className="seat occupied" key={p.id}><div className="avatar large" style={{ background: p.color }}>{p.name[0].toUpperCase()}<i className={p.connected?"online":"offline"} /></div><div><strong>{p.name}</strong><span>{p.id === game.ownerId ? "Owner" : p.connected ? "Connected" : "Disconnected"}</span></div>{p.id === game.ownerId && <Crown />}{owner && p.id !== game.me && <button type="button" className="seat-remove" aria-label={"Remove "+p.name} title={"Remove "+p.name} disabled={busy} onClick={()=>act("removePlayer",{player:p.id})}><X/></button>}</div> : <div className="seat open" key={i}><div className="empty-seat"><Users /></div><div><strong>Open seat</strong></div></div>})}</div></div><aside className="settings-card"><div className="settings-head"><Landmark /><div><p>Game settings</p>{!owner && <span>Only the owner can change these</span>}</div></div><div className="settings-body"><div><LobbySelect label="Island size" value={game.settings.mapSize} disabled={!owner || busy} onChange={(v: string) => act("updateSettings", { mapSize: v })} options={MAP_SIZE_KEYS.map(s=>[s,`${MAP_SIZES[s].label} · ${MAP_SIZES[s].tiles} tiles · ${MAP_SIZES[s].players}p`])} /><MapShapePicker size={game.settings.mapSize} value={game.settings.mapShape||"classic"} disabled={!owner||busy} onChange={shape=>act("updateSettings",{mapShape:shape})}/><p className="settings-foot">{previewBoard.tiles.length} land · {previewBoard.ports.length} harbors</p><MapRecommendation size={game.settings.mapSize} players={game.players.length}/><div className="lobby-select"><span>Coastal starts</span><label className="setting-switch"><input type="checkbox" role="switch" checked={coastal} disabled={!owner || busy} onChange={event => void act("updateSettings", { coastalStarts: event.target.checked })}/><i aria-hidden="true"/><span>Allow first settlements by the sea</span></label></div></div><div><LobbySelect label="Layout" value={game.settings.mapStyle || "balanced"} disabled={!owner || busy} onChange={(v: string) => act("updateSettings", { mapStyle: v })} hint={LAYOUT_HINTS[game.settings.mapStyle || "balanced"]} hints={Object.values(LAYOUT_HINTS)} options={[["balanced","Balanced"],["classic","Spiral"],["wild","Wild"]]} /><LobbySlider label="Points to win" unit="points" value={game.settings.targetPoints} range={TARGET_POINTS} disabled={!owner} busy={busy} onCommit={targetPoints => act("updateSettings", { targetPoints })} hint={pointsHint} /><LobbySelect label="Clock" value={game.settings.turnTimer} disabled={!owner || busy} onChange={(v: string) => act("updateSettings", { turnTimer: +v })} hint="When time runs out, the turn ends." options={TURN_TIMERS.map(seconds=>[String(seconds),seconds<120?seconds+" seconds":seconds/60+" minutes"])} /><DiscardLimitSetting game={game} disabled={!owner} busy={busy} act={act}/></div></div></aside><footer className="lobby-start"><p role="status">{!fitsSetup ? `Only ${startingSpots} ${coastal ? "" : "inland "}starting spots for ${game.players.length} players. ${coastal ? "Choose a larger island." : "Choose a larger island or allow coastal starts."}` : game.players.length < 2 ? "At least one more player has to join." : owner ? `${game.players.length} players are in. Start when everyone is ready.` : `${game.players.length} players are in.`}</p>{owner ? <button className="primary full start-game" disabled={busy || game.players.length < 2 || !fitsSetup} onClick={() => act("start")}><Anchor /> Start game <ArrowRight /></button> : <div className="waiting-owner"><span /><p>Waiting for {host?.name || "the owner"} to start</p></div>}</footer></section>{error && <div className="toast error"><X />{error}</div>}{toast && <div className="toast success"><Check />{toast}</div>}</main>;
}
/** What each choice does, in one line. It stays on screen because phones have no hover. */
const LAYOUT_HINTS: Record<string, string> = {
  balanced: "Fair start for everyone. Every resource gets good and bad numbers, and 6s and 8s never touch.",
  classic: "Numbers spiral in from the coast, like the board game. Resources land anywhere, so some spots are better.",
  wild: "Everything is random. Expect great spots, terrible ones, and 6s and 8s side by side.",
};
const pointsHint = (points: number) => points < TARGET_POINTS.standard ? "A shorter game." : points === TARGET_POINTS.standard ? "Same as the board game." : points <= 12 ? "A longer game." : "The map may fill up before a win.";
/** One line of help that takes the room of its longest version from the start, so changing it moves nothing. */
function SteadyHint({ id, text, all }: { id: string; text: string; all: string[] }) {
  return <small id={id} className="steady-hint"><span>{text}</span>{[...new Set(all)].filter(other => other !== text).map(other => <span className="spare" aria-hidden="true" key={other}>{other}</span>)}</small>;
}
function LobbySelect({ label, value, disabled, onChange, options, hint, hints = [] }: any) { const hintId = useId(); return <label className="lobby-select"><span>{label}</span><select aria-label={label} aria-describedby={hint ? hintId : undefined} value={String(value)} disabled={disabled} onChange={e => onChange(e.target.value)}>{options.map(([v,l]: string[]) => <option value={v} key={v}>{l}</option>)}</select>{hint && <SteadyHint id={hintId} text={hint} all={hints}/>}</label>; }

/**
 * A whole number on a notched slider, with the number beside it. The number follows the thumb,
 * and the setting is saved once the thumb is let go, so a drag sends one change.
 */
function LobbySlider({ label, unit, value, range, disabled, busy, onCommit, hint, children }: { label: string; unit: string; value: number; range: { min: number; max: number }; disabled: boolean; busy: boolean; onCommit: (value: number) => Promise<unknown>; hint: (value: number) => string; children?: ReactNode }) {
  const hintId = useId(), input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<number | null>(null), [released, setReleased] = useState(true), [sending, setSending] = useState(false);
  const shown = draft ?? value;
  useEffect(() => { // React's onChange follows every step of a drag; the browser's own "change" comes when it ends.
    const slider = input.current!, release = () => setReleased(true);
    slider.addEventListener("change", release);
    return () => slider.removeEventListener("change", release);
  }, []);
  useEffect(() => {
    if (draft === null || !released || sending || busy) return;
    if (draft === value) { setDraft(null); return; }
    setSending(true);
    void onCommit(draft).finally(() => { setSending(false); setDraft(now => now === draft ? null : now); });
  }, [draft, released, sending, busy, value, onCommit]);
  return <div className="lobby-select lobby-slider"><span>{label}</span><div>
    <span className="slider-track" style={{ "--at": (shown - range.min) / (range.max - range.min) } as CSSProperties}>
      <span className="slider-notches" aria-hidden="true">{Array.from({ length: range.max - range.min + 1 }, (_, i) => <i key={i}/>)}</span>
      <input ref={input} type="range" min={range.min} max={range.max} step={1} value={shown} disabled={disabled} aria-label={label} aria-valuetext={`${shown} ${unit}`} aria-describedby={hintId} onChange={event => { setReleased(false); setDraft(Number(event.target.value)); }}/>
    </span>
    <b aria-hidden="true">{shown}</b>
    {children}
  </div><SteadyHint id={hintId} text={hint(shown)} all={Array.from({ length: range.max - range.min + 1 }, (_, i) => hint(range.min + i))}/></div>;
}

/** Follows the number of players until the owner turns that off or moves the slider. */
function DiscardLimitSetting({ game, disabled, busy, act }: { game: PublicState; disabled: boolean; busy: boolean; act: TableAction }) {
  const limit = discardLimit(game), set = (discardLimit: number) => act("updateSettings", { discardLimit });
  return <LobbySlider label="Discard limit" unit="cards" value={limit} range={DISCARD_LIMITS} disabled={disabled} busy={busy} onCommit={set} hint={cards => `When a 7 is rolled, anyone holding more than ${cards} cards discards half.`}>
    <label className="setting-switch"><input type="checkbox" role="switch" checked={!game.settings.discardLimit} disabled={disabled || busy} onChange={event => void set(event.target.checked ? 0 : limit)}/><i aria-hidden="true"/><span>Adjust to player count</span></label>
  </LobbySlider>;
}

function MapShapePicker({size,value,onChange,disabled=false}:{size:MapSize;value:MapShape;onChange:(shape:MapShape)=>void;disabled?:boolean}){
  const boards=useMemo(()=>MAP_SHAPE_KEYS.map(shape=>({shape,board:createBoard(size,"SHAPE-PREVIEW","balanced",shape)})),[size]);
  const colors:Record<string,string>={lumber:"#3f9f4a",grain:"#f7c93b",wool:"#a5d64d",brick:"#e2794c",ore:"#a3afbf",desert:"#ecd49a"};
  return <fieldset className="map-picker" disabled={disabled}><legend>Landscape</legend><div className="map-shape-grid">{boards.map(({shape,board})=>{
    const vertices=new Map(board.vertices.map(v=>[v.id,v]));
    return <button type="button" className={value===shape?"chosen":""} key={shape} aria-pressed={value===shape} onClick={()=>onChange(shape)}>
      <svg viewBox={`38 38 ${board.width-76} ${board.height-76}`} aria-hidden="true">{board.tiles.map(t=><polygon key={t.id} points={t.vertices.map(id=>{const v=vertices.get(id)!;return v.x+","+v.y;}).join(" ")} fill={colors[t.terrain]} stroke="#f5e3b2" strokeWidth="4"/>)}</svg>
      <span>{MAP_SHAPES[shape].label}</span>{value===shape&&<Check/>}
    </button>;
  })}</div></fieldset>;
}
function MapRecommendation({size,players}:{size:MapSize;players:number}){
 const recommended=MAP_SIZES[recommendMap(players)].players;
 const capacity=MAP_SIZES[size].players;
 // The line is always there, empty when the size fits, so the warning has a place to appear in.
 return <p className="map-recommendation" role="status">{players<2||capacity===recommended?"":`Island might be too ${capacity<recommended?"small":"large"} for ${players} players.`}</p>;
}

function KenneyDie({ n }: { n: number }) {
  const face = Math.max(1, Math.min(6, n));
  return <svg className="kenney-die" viewBox="0 0 64 64" aria-label={`Die showing ${face}`} role="img"><image href="/assets/kenney/dice-white.svg" x={-80 * (face - 1)} y="0" width="464" height="64"/></svg>;
}

/** The dice are thrown from the roll button and settle beside it. The last roll stays, dimmed, until the next one. */
function DiceTray({dice,latest,roll}:{dice:[number,number]|null;latest:[number,number]|null;roll:number}) {
  const last=useRef(latest);if(latest)last.current=latest;
  const [tumble,setTumble]=useState<[number,number]|null>(null),seen=useRef(roll);
  useLayoutEffect(()=>{
    if(roll===seen.current)return;
    seen.current=roll;
    if(matchMedia("(prefers-reduced-motion:reduce)").matches)return;
    const face=()=>1+Math.floor(Math.random()*6);
    setTumble([face(),face()]);
    const spin=setInterval(()=>setTumble([face(),face()]),90),stop=setTimeout(()=>{clearInterval(spin);setTumble(null);},DICE_MS);
    return()=>{clearInterval(spin);clearTimeout(stop);};
  },[roll]);
  const shown=last.current;if(!shown)return null;
  const faces=tumble||shown,total=shown[0]+shown[1];
  return <div className={`dice-tray ${tumble?"rolling":dice?"rolled":"idle"}`} role="img" aria-label={`Last roll ${total}`}><KenneyDie n={faces[0]}/><KenneyDie n={faces[1]}/><b className={total===7?"seven":""}>{tumble?"":total}</b></div>;
}

function ResourceCardFace({ resource, count }: { resource: Resource; count?: number }) {
  return <div className={`resource-card ${resource}`} aria-hidden="true"><ResourceGlyph resource={resource}/><small>{resourceMeta[resource].label}</small>{count && count > 1 ? <b className="stack-count">×{count}</b> : null}</div>;
}

function DiscardDialog({limit,playerName,resources,required,receipt,busy,confirm,finished,clock,started}:{limit:number;clock:number;started:number;playerName:string;resources:Inventory;required:number;receipt:Inventory|null;busy:boolean;confirm:(cards:Inventory)=>Promise<boolean>;finished:()=>void}) {
  const [selected,setSelected]=useState<Inventory>(empty);
  const [sending,setSending]=useState(false),[failed,setFailed]=useState(false);
  const root=useRef<HTMLElement>(null),finish=useRef(finished);
  const original=useRef(Object.fromEntries(RESOURCES.map(r=>[r,resources[r]+(receipt?.[r]||0)])) as Inventory),target=useRef(required || RESOURCES.reduce((n,r)=>n+(receipt?.[r]||0),0));
  finish.current=finished;
  const chosen=receipt || selected, total=RESOURCES.reduce((n,r)=>n+chosen[r],0);
  const locked=busy || sending || !!receipt;
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement;
    root.current?.focus();
    const trap=(event:KeyboardEvent)=>{
      if (event.key==="Escape") {event.preventDefault();event.stopPropagation();}
      if(event.key!=="Tab" || !root.current)return;
      const items=[...root.current.querySelectorAll<HTMLElement>('button:not([disabled]),[tabindex="0"]')];
      if(!items.length){event.preventDefault();root.current.focus();return;}
      const index=items.indexOf(document.activeElement as HTMLElement);
      if(event.shiftKey && index<=0){event.preventDefault();items.at(-1)?.focus();}
      else if(!event.shiftKey && (index===-1 || index===items.length-1)){event.preventDefault();items[0]?.focus();}
    };
    document.addEventListener("keydown",trap,true);
    return()=>{document.removeEventListener("keydown",trap,true);if(previous?.isConnected)previous.focus();else document.querySelector<HTMLButtonElement>(".table-tools button")?.focus();};
  },[]);
  useEffect(()=>{
    if(!receipt)return;
    root.current?.focus();
    const timer=setTimeout(()=>finish.current(),1150);
    return()=>clearTimeout(timer);
  },[receipt]);
  const change=(r:Resource,delta:number)=>{
    if(locked)return;
    setSelected(current=>{
      const count=RESOURCES.reduce((n,key)=>n+current[key],0);
      if(delta>0 && (count>=target.current || current[r]>=resources[r]))return current;
      return {...current,[r]:Math.max(0,current[r]+delta)};
    });
  };
  const submit=async()=>{
    if(locked || total!==target.current)return;
    setSending(true);setFailed(false);
    try {if(!await confirm({...selected}))setFailed(true);}
    finally{setSending(false);}
  };
  return <div className="discard-backdrop"><section ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="discard-title" aria-describedby="discard-help" className={`discard-dialog ${receipt?"returning":""}`}>
    <header><span className="discard-seven">{receipt?<Check/>:"7"}</span><div><small className="discard-owner">{playerName}</small><h2 id="discard-title">{receipt?"Cards returned":"Choose "+target.current+" to discard"}</h2><p id="discard-help" className={failed?"discard-error":""} role={failed?"alert":undefined}>{receipt?"Back to the supply":failed?"That did not go through. Try again.":`More than ${limit} resources · return half, rounded down`}</p></div>{clock>0&&!receipt&&<TurnTimer started={started} seconds={clock}/>}</header>
    <div className="discard-destination" aria-hidden="true"><Landmark/><span>Supply</span></div>
    <div className="discard-cards">{RESOURCES.map((r,i)=><div className={`discard-choice ${chosen[r]?"selected":""}`} key={r} style={{"--delay":i*CARD_STAGGER_MS+"ms"} as any}>
      <button className={`mini-resource-card ${r}`} disabled={locked || total>=target.current || chosen[r]>=resources[r]} onClick={()=>change(r,1)} aria-label={`Discard one ${resourceMeta[r].label}; ${chosen[r]} selected, ${resources[r]} held`} title={resourceMeta[r].label}><ResourceGlyph resource={r}/><small className="held-count">{receipt?original.current[r]:resources[r]}</small>{chosen[r]>0 && <span className="selected-tick"><Check/></span>}</button>
      <div className="quantity-stepper"><button disabled={locked || !chosen[r]} onClick={()=>change(r,-1)} aria-label={`Keep one ${resourceMeta[r].label}`}><Minus/></button><output aria-label={`${resourceMeta[r].label} to discard`}>{chosen[r]}</output><button disabled={locked || total>=target.current || chosen[r]>=resources[r]} onClick={()=>change(r,1)} aria-label={`Discard another ${resourceMeta[r].label}`}><Plus/></button></div>
      {receipt && chosen[r]>0 && <div className={`discard-flying-card ${r}`} aria-hidden="true"><ResourceGlyph resource={r}/><b>×{chosen[r]}</b></div>}
    </div>)}</div>
    <footer><div className="discard-progress"><span role="status" aria-live="polite">{total}<small> / {target.current}</small></span><div role="progressbar" aria-label="Discard selection" aria-valuemin={0} aria-valuemax={target.current} aria-valuenow={total}><i style={{width:(total/Math.max(1,target.current))*100+"%"}}/></div></div><button className="primary" data-own-sound disabled={locked || total!==target.current} onClick={submit}>{receipt?<Check/>:<Layers/>}{receipt?"Returned":sending?"Returning…":"Discard "+target.current}</button></footer>
  </section></div>;
}


/** One stack per resource, in a fixed order, with its count. Cards still on their way leave an empty slot to land in. */
/** When a stack opens, closes or widens, the others slide to their new places instead of jumping. */
function useSlidingHand(hand: React.RefObject<HTMLDivElement | null>) {
  const last = useRef<{ width: number; spots: Map<string, { left: number; face: number }> }>({ width: 0, spots: new Map() });
  useLayoutEffect(() => {
    const root = hand.current; if (!root) return;
    const spots = new Map<string, { left: number; face: number }>(), before = last.current, still = before.width !== root.clientWidth || document.hidden || matchMedia("(prefers-reduced-motion:reduce)").matches;
    for (const node of root.querySelectorAll<HTMLElement>("[data-hand]")) {
      const now = { left: node.offsetLeft, face: node.querySelector<HTMLElement>(".resource-card")?.offsetWidth || 0 }, old = before.spots.get(node.dataset.hand!);
      spots.set(node.dataset.hand!, now);
      if (!old || still || (old.left === now.left && old.face === now.face)) continue;
      // Start from where it is on screen, even halfway through an earlier slide.
      const from = old.left + (parseFloat(getComputedStyle(node).translate) || 0) - now.left;
      node.getAnimations().filter(motion => motion.id === "slide").forEach(motion => motion.cancel());
      node.animate([{ translate: `${from}px 0`, scale: `${old.face && now.face ? old.face / now.face : 1} 1`, transformOrigin: "0 50%" }, { translate: "0px 0", scale: "1 1", transformOrigin: "0 50%" }], { id: "slide", duration: SLIDE_MS, easing: "cubic-bezier(.3,0,.1,1)" });
    }
    last.current = { width: root.clientWidth, spots };
  });
}
function ResourceHand({limit=7,resources,held,progress=0,cards=[],onTrade,onProgress}:{limit?:number;resources:Inventory;held?:Held;progress?:number;cards?:string[];onTrade?:(resource:Resource)=>void;onProgress?:()=>void}) {
  const hand=useRef<HTMLDivElement>(null);useSlidingHand(hand);
  // `here` have landed. `room` also counts the cards in the air, whose places are already open.
  const stacks=RESOURCES.map(r=>{const here=Math.max(0,resources[r]-(held?.mine[r]||0));return {r,here,room:Math.min(resources[r],here+(held?.coming[r]||0))};}).filter(stack=>stack.room);
  const total=stacks.reduce((n,stack)=>n+stack.here,0),landed=without(cards,held?.cards||[]),kinds=[...new Set(landed)];
  const drawn=Math.max(0,progress-(held?.cards.length||0)),space=Math.min(progress,drawn+(held?.comingCards||0));
  // Until the new card lies on top, the stack stays where it was and the extra width is free on its right.
  const fan=(here:number,room:number,most:number)=>{const extra=Math.min(most,room-1),under=Math.min(most,Math.max(0,here-1));return {under:Array.from({length:under},(_,i)=>i+1),style:{"--extra":extra,"--free":here?extra-under:0} as any};};
  return <div className="table-hand" ref={hand} role="group" aria-label={`${total} resource cards in your hand`}>
    {stacks.map(({r,here,room})=>{
      const {under,style}=fan(here,room,3);
      return <button key={r} data-hand={r} data-empty={here?undefined:""} disabled={!here} className="hand-card" data-tip={`Trade ${resourceMeta[r].label}`} aria-label={`${resourceMeta[r].label}, ${here} ${here===1?"card":"cards"}, trade`} onClick={()=>onTrade?.(r)} style={style}>
        {under.map(i=><i key={i} className={`card-underlay ${r}`} style={{"--i":i} as any}/>)}
        <ResourceCardFace resource={r}/>{here>1&&<b className="stack-count">{here}</b>}
      </button>;
    })}
    {space>0&&<button data-hand="progress" data-empty={drawn?undefined:""} disabled={!drawn} className="hand-card progress-stack" data-tip="See and play your progress cards" aria-label={`${drawn} progress ${drawn===1?"card":"cards"}, open${landed.length?": "+landed.map(card=>PROGRESS_CARDS[card].name).join(", "):""}`} onClick={onProgress} style={fan(drawn,space,2).style}>{fan(drawn,space,2).under.map(i=><i key={i} className="card-underlay progress-card" style={{"--i":i} as any}/>)}<div className={`resource-card progress-card ${kinds.length===1?"face-"+kinds[0]:""}`} aria-hidden="true">{kinds.length===1?<><ProgressArt card={kinds[0]}/><small>{PROGRESS_CARDS[kinds[0]].name}</small></>:kinds.length?<><span className="progress-kinds">{kinds.map(kind=><ProgressArt key={kind} card={kind}/>)}</span><small>Progress</small></>:<><Sparkles/><small>Progress</small></>}</div>{drawn>1&&<b className="stack-count">{drawn}</b>}</button>}
    {!stacks.length&&!space&&<span className="empty-hand">Your cards will appear here</span>}
    {total>limit&&<span className="hand-warning" role="note" title={`If a 7 is rolled you discard ${Math.floor(total/2)} cards`}><b>{total}</b> cards · a 7 takes {Math.floor(total/2)}</span>}
  </div>;
}

/** Always written from the reader's side: what comes to you, what leaves you. */
/** Says who has just taken a two-point bonus. Small, brief and in the corner, below any offers so their buttons never move. */
function AwardNews({ game }: { game: PublicState }) {
  const previous = useRef(game), [news, setNews] = useState<{ id: number; items: AwardChange[] }>({ id: 0, items: [] });
  useEffect(() => {
    const items = awardsBetween(previous.current, game); previous.current = game;
    if (items.length) setNews({ id: game.revision, items });
  }, [game]);
  useEffect(() => { if (!news.items.length) return; const timer = setTimeout(() => setNews(now => ({ ...now, items: [] })), 4500); return () => clearTimeout(timer); }, [news.id, news.items.length]);
  const named = (id: string | null) => game.players.find(p => p.id === id);
  return <div className="award-news" role="status">{news.items.map(({ kind, owner, from }) => {
    const holder = named(owner), loser = named(from), title = kind === "road" ? "Longest road" : "Largest army";
    const size = holder && (kind === "road" ? `${roadLength(game, holder.id)} roads in a row` : `${holder.army} knights played`);
    return <article className="table-offer award-card" key={news.id + kind} style={{ "--player": (holder || loser)?.color } as any}>
      <span className="award-mark" aria-hidden="true">{kind === "road" ? <Route/> : <Swords/>}</span>
      <div><small>{title}</small><b>{holder ? <>{holder.name} <i>+2 points</i></> : "Nobody holds it now"}</b><small>{holder ? size + (loser ? `, taken from ${loser.name}` : "") : `${loser?.name} loses 2 points`}</small></div>
    </article>;
  })}</div>;
}
/** Every offer, for everyone. One is open; the others are a line each, or on phones a mark on the player's seat. Only those who may answer get buttons, and an answer can be changed until time runs out. */
function TradeOffers({ game, act, onCounter, busy, compact, skew, open: shown, show, dock, clock }: { dock?:HTMLElement|null; clock?:ReactNode; game: PublicState; act: TableAction; busy:boolean; onCounter:(offer:PublicState["offers"][number])=>void; compact:boolean; skew:number; open:string|null; show:(offer:string|null)=>void }) {
  const me = game.players.find(p=>p.id===game.me), active=game.players[game.turnIndex], find=(id?:string|null)=>game.players.find(p=>p.id===id);
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{if(!game.offers.length)return;setNow(Date.now());const timer=setInterval(()=>setNow(Date.now()),500);return()=>clearInterval(timer);},[game.offers]);
  const trading=game.stage==="action"&&!game.mustMoveRobber;
  return <div className="table-offers">{game.offers.map(o => {
    const left=o.createdAt+skew+OFFER_MS-now, from=find(o.from);
    if(left<=0||!from)return null;
    const mine=o.from===game.me, asked=askedFor(game,o), accepted=o.acceptedBy||[], rejected=o.rejectedBy||[];
    const forMe=!!me&&asked.some(p=>p.id===me.id), final=active?.id===game.me, yes=accepted.includes(game.me), no=rejected.includes(game.me);
    const missing=forMe?RESOURCES.filter(r=>me.resources[r]<o.receive[r]):[], open=trading&&!busy, choose=mine&&final;
    const title=mine?o.target?`You offer ${find(o.target)?.name}`:"Your offer":o.target&&!forMe?`${from.name} offers ${find(o.target)?.name}`:`${from.name} offers`;
    if(o.id!==shown){
      if(compact)return null;
      const role=offerRole(game,o);
      return <button className={`offer-row ${role}`} key={o.id} style={{"--player":from.color} as any} aria-expanded={false} aria-label={`${title}: ${OFFER_ROLES[role]}. ${mine||forMe?"You get":"Wants"} ${inventoryText(forMe?o.give:o.receive)}, ${mine||forMe?"you give":"gives"} ${inventoryText(forMe?o.receive:o.give)}`} title="Show this offer" onClick={()=>show(o.id)}>
        <span className="avatar" style={{background:from.color}}>{from.name[0]}</span><ArrowDown className="get"/><ResourceBundle inventory={forMe?o.give:o.receive}/><ArrowUp className="give"/><ResourceBundle inventory={forMe?o.receive:o.give}/>{role!=="ask"&&role!=="mine"&&role!=="look"&&role!=="short"&&<i className="row-mark">{roleMark(role)}</i>}
      </button>;
    }
    const answer=async(type:string)=>{if(await act(type,{offer:o.id}))show(null);}, takers=accepted.map(id=>find(id)).filter(p=>!!p);
    const waiting=asked.filter(p=>!(choose&&accepted.includes(p.id))&&!(forMe&&asked.length===1));
    const giving=forMe?o.receive:o.give, getting=forMe?o.give:o.receive, seconds=Math.ceil(left/1000);
    const actions=forMe&&<div className="offer-actions"><button className="yes" data-own-sound={final||undefined} title={missing.length?"You do not have those cards":"Accept trade"} aria-label="Accept trade" aria-pressed={yes} disabled={!open||yes||missing.length>0} onClick={()=>void answer("acceptTrade")}><Check/><span>{yes?"Accepted":"Accept"}</span></button><button className="edit" title="Change the offer" aria-label="Counteroffer" disabled={!open} onClick={()=>onCounter(o)}><Pencil/><span>Change</span></button><button className="no" title="Decline trade" aria-label="Decline trade" aria-pressed={no} disabled={busy||no} onClick={()=>void answer("rejectTrade")}><X/><span>{no?"Declined":"Decline"}</span></button></div>;
    const replies=waiting.length>0&&<div className="offer-replies">{waiting.map(p=>{const said=accepted.includes(p.id)?"accepted":rejected.includes(p.id)?"declined":"thinking";return <span key={p.id} className={said} title={`${p.name}: ${said}`} aria-label={`${p.name}: ${said}`}><i style={{background:p.color}}>{p.name[0]}</i>{said==="accepted"?<Check/>:said==="declined"?<X/>:null}</span>;})}</div>;
    if(compact)return dock?createPortal(<article className={`table-offer ${no?"declined":""}`} key={o.id} style={{"--player":from.color,"--left":left/OFFER_MS} as any} aria-label={`${title}, ${seconds} seconds left`}>
      <span className="dock-from"><span className="avatar" style={{background:from.color}}>{from.name[0]}</span>{clock}</span>
      <span className="dock-cards"><span className="offer-line get"><ArrowDown aria-label={mine||forMe?"You get":"Wants"}/><ResourceBundle inventory={getting}/></span><span className="offer-line give"><ArrowUp aria-label={mine||forMe?"You give":"Gives"}/><ResourceBundle inventory={giving}/></span></span>
      {actions||<div className="dock-answers">{choose&&takers.map(p=><button key={p.id} className="offer-take" data-own-sound disabled={!open} title={`Trade with ${p.name}`} aria-label={`Trade with ${p.name}`} onClick={()=>act("confirmTrade",{offer:o.id,player:p.id})}><i style={{background:p.color}}>{p.name[0]}</i><Check/></button>)}{replies}</div>}
      {mine&&<button className="offer-withdraw" disabled={busy} aria-label="Withdraw offer" onClick={()=>act("cancelTrade",{offer:o.id})}><X/>Withdraw</button>}
      <button className="dock-hide" title="Hide this offer" aria-label="Hide this offer" onClick={()=>show(null)}><Minus/></button>
      <span className="sr-only" role="status">{forMe&&yes?`You accepted. ${from.name} picks who to trade with.`:missing.length?`You have no spare ${missing.map(r=>resourceMeta[r].label).join(" or ")}`:""}</span>
      <i className="offer-time" aria-hidden="true"/>
    </article>,dock,o.id):null;
    return <article className={`table-offer ${mine?"mine":""} ${no?"declined":""} ${!mine&&!forMe?"onlooking":""}`} key={o.id} style={{"--player":from.color,"--left":left/OFFER_MS} as any} aria-label={title}>
      <header><span className="avatar" style={{background:from.color}}>{from.name[0]}</span><b>{title}</b><span className={"offer-clock"+(left<=10_000?" low":"")} aria-label={`${Math.ceil(left/1000)} seconds left`}>{Math.ceil(left/1000)}</span><button className="round-control" title="Hide this offer" aria-label="Hide this offer" onClick={()=>show(null)}><Minus/></button></header>
      <div className="offer-line get"><ArrowDown/><small>{mine||forMe?"You get":"Wants"}</small><ResourceBundle inventory={forMe?o.give:o.receive}/></div>
      <div className="offer-line give"><ArrowUp/><small>{mine||forMe?"You give":"Gives"}</small><ResourceBundle inventory={forMe?o.receive:o.give}/></div>
      {choose&&takers.length>0&&<div className={`offer-takers ${takers.length>2?"many":""}`}>{takers.length>2&&<small>Pick who to trade with</small>}{takers.map(p=><button key={p.id} className="offer-take" data-own-sound disabled={!open} title={`Trade with ${p.name}`} aria-label={`Trade with ${p.name}`} onClick={()=>act("confirmTrade",{offer:o.id,player:p.id})}><i style={{background:p.color}}>{p.name[0]}</i>{takers.length<3&&<span>Trade with {p.name}</span>}<Check/></button>)}</div>}
      {replies}
      {forMe&&yes&&<small className="offer-waiting" role="status">You accepted. {from.name} picks who to trade with.</small>}
      {actions}
      {mine&&<button className="offer-withdraw" disabled={busy} onClick={()=>act("cancelTrade",{offer:o.id})}><X/>Withdraw offer</button>}
      {missing.length>0&&<small className="offer-missing">You have no spare {missing.map(r=>resourceMeta[r].label).join(" or ")}</small>}
      <i className="offer-time" aria-hidden="true"/>
    </article>;
  })}<AwardNews game={game}/></div>;
}
function ResourceBundle({inventory}: {inventory:Inventory}) {
  return <span className="resource-bundle" aria-label={inventoryText(inventory)}>{RESOURCES.filter(r=>inventory[r]>0).map(r=><i className={r} key={r} title={resourceMeta[r].label}><ResourceGlyph resource={r}/><b>{inventory[r]}</b></i>)}</span>;
}

function ResourceSymbol({ resource }: { resource: Resource }) {
  if (resource === "lumber") return <><path d="M0-19-14 1h8l-9 12h12v9H3v-9h12L6 1h8Z"/><rect x="-3" y="13" width="6" height="10" rx="1"/></>;
  if (resource === "brick") return <><rect x="-19" y="-13" width="17" height="10" rx="2"/><rect x="2" y="-13" width="17" height="10" rx="2"/><rect x="-10" y="1" width="18" height="10" rx="2"/><rect x="-19" y="15" width="17" height="9" rx="2"/><rect x="2" y="15" width="17" height="9" rx="2"/></>;
  if (resource === "grain") return <><path d="M0 24V-20M0 11-11 1M0 3 11-7M0-6-10-15M0-13 8-21" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round"/><ellipse cx="-11" cy="0" rx="5" ry="8" transform="rotate(-45 -11 0)"/><ellipse cx="11" cy="-8" rx="5" ry="8" transform="rotate(45 11 -8)"/><ellipse cx="-10" cy="-15" rx="5" ry="8" transform="rotate(-45 -10 -15)"/><ellipse cx="8" cy="-21" rx="5" ry="8" transform="rotate(45 8 -21)"/></>;
  if (resource === "wool") return <><circle cx="-11" cy="-4" r="10"/><circle cx="0" cy="-10" r="12"/><circle cx="12" cy="-4" r="10"/><rect x="-17" y="-2" width="32" height="17" rx="8"/><circle cx="18" cy="3" r="7"/><rect x="-11" y="12" width="5" height="10" rx="2"/><rect x="7" y="12" width="5" height="10" rx="2"/></>;
  return <><path d="m-20 15 8-23 12-10 9 12 12 21Z"/><path d="m-9 15 9-21 8 21Z" opacity=".52"/><path d="m-12-8 7 6 5-16" fill="none" stroke="currentColor" strokeWidth="3"/></>;
}

function ResourceGlyph({ resource }: { resource: Resource }) {
  return <svg className="resource-glyph" viewBox="-28 -28 56 56" aria-hidden="true"><g><ResourceSymbol resource={resource}/></g></svg>;
}

function TerrainArt({ terrain, x, y, scale = 1 }: {terrain:Board["tiles"][number]["terrain"];x:number;y:number;scale?:number}) {
  return <g className={`terrain-art ${terrain}-art`} transform={`translate(${x} ${y}) scale(${scale})`} aria-hidden="true">
    {terrain==="lumber" ? <><ellipse cy="18" rx="27" ry="5" fill="#29533b" opacity=".2"/>{[-15,12,0].map((dx,i)=><g key={dx} transform={`translate(${dx} ${i===2?-6:2}) scale(${i===2?1:.8})`}><path d="M-3 10h6v13h-6" fill="#785235"/><path d="M0-22-13-3h6l-12 17h38L7-3h6Z" fill={i===2?"#276d43":"#43834c"} stroke="#26563a" strokeWidth="1.5"/><path d="m0-17-7 11h7" fill="#65a063"/></g>)}</> :
    terrain==="brick" ? <><ellipse cy="18" rx="27" ry="5" fill="#7c3d2c" opacity=".2"/>{[[-22,5],[-2,5],[-12,-8],[8,-8],[-2,-21]].map(([a,b],i)=><g key={i}><rect x={a} y={b} width="19" height="12" rx="2" fill="#f2b189" stroke="#99593d" strokeWidth="1.7"/><path d={`M${a+2} ${b+3}h15`} stroke="#ffdab1" strokeWidth="2"/></g>)}</> :
    terrain==="wool" ? <><ellipse cy="17" rx="27" ry="5" fill="#466e3d" opacity=".2"/><path d="M-14 8v13M8 8v13" stroke="#655748" strokeWidth="5" strokeLinecap="round"/><path d="M-21 0c-7-10 3-16 10-13 4-9 17-8 20 0 10-3 18 8 9 15-1 14-34 17-39-2Z" fill="#fff8e6" stroke="#799365" strokeWidth="1.5"/><path d="M15-4c15-5 16 16 6 18-8 0-10-10-6-18Z" fill="#62584a"/><circle cx="24" cy="1" r="1.7" fill="#fff9ed"/><path d="m15-3-7-5" stroke="#62584a" strokeWidth="4" strokeLinecap="round"/></> :
    terrain==="ore" ? <><path d="m-27 18 14-37 12 19 10-26 20 44Z" fill="#546578" stroke="#43596a" strokeWidth="1.5"/><path d="m-13-19 6 15-6-4-5 7-3-1Zm22-7L1-5l8-6 5 8 2-5Z" fill="#e9efdf"/><path d="m9-10 20 28H9Zm-22 2L0 18h-13Z" fill="#81939b"/></> :
    terrain==="grain" ? <><path d="m-11 21 7-38M0 22 5-46M10 20l9-34" stroke="#966c24" strokeWidth="2.5" transform="translate(0 10) scale(.85)"/>{[-13,0,13].map((a,i)=><g key={i} transform={`translate(${a} ${i===1?-7:3}) rotate(12)`}><path d="M0 19v-37" stroke="#a57422" strokeWidth="2.5"/>{[-10,0,10].map(b=><g key={b}><ellipse cx="-5" cy={b-8} rx="4" ry="7" transform={`rotate(-38 -5 ${b-8})`} fill="#ffe08b" stroke="#bc8c31" strokeWidth="1"/><ellipse cx="5" cy={b-12} rx="4" ry="7" transform={`rotate(38 5 ${b-12})`} fill="#ffe08b" stroke="#bc8c31" strokeWidth="1"/></g>)}</g>)}</> :
    <><path d="M-30 18Q-10-16 9 18M-3 18Q15-6 30 18" fill="#edce8c" stroke="#b5975c" strokeWidth="1.5"/><path d="M4 2v-25m0 12h8v-9M4-6h-8v-7" fill="none" stroke="#8d9560" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/></>}
  </g>;
}

function BoardView({ board, game, onSelect, interactive, buildMode, lit = [], fresh = [], dock, clock }: { dock?: HTMLElement | null; clock?: ReactNode; board: Board; game: PublicState; onSelect: (k:"tile"|"vertex"|"edge", id:string)=>void; interactive:boolean; buildMode: BuildMode; lit?: string[]; fresh?: string[] }) {
  const vertices = new Map(board.vertices.map(v => [v.id, v])), centerX = board.width / 2, centerY = board.height / 2;
  const wantsRoad = game.stage === "setup" ? game.setupPending === "road" : buildMode === "road";
  const compact=useCompactLayout(), camera=useBoardCamera(board.width,board.height);
  const [candidate,setCandidate]=useState<{kind:"tile"|"vertex"|"edge";id:string}|null>(null);
  const [portInfo,setPortInfo]=useState<string|null>(null); // The harbor whose rate is on show.
  useEffect(()=>{setCandidate(null);setPortInfo(null);},[game.turnIndex,game.stage,game.mustMoveRobber,buildMode,board.width,board.height]);
  useEffect(()=>{const cancel=(e:KeyboardEvent)=>{if(e.key==="Escape"){setCandidate(null);setPortInfo(null);}};window.addEventListener("keydown",cancel);return()=>window.removeEventListener("keydown",cancel);},[]);
  const select=(kind:"tile"|"vertex"|"edge",id:string)=>{setPortInfo(null);if(compact)setCandidate({kind,id});else onSelect(kind,id);};
  const wantsSettlement = game.stage === "setup" ? game.setupPending === "settlement" : buildMode === "settlement";
  const choosingRaider = game.mustMoveRobber && interactive;
  const legalRoads = new Set(interactive && !choosingRaider && wantsRoad ? legalRoadEdges(game, game.me) : []);
  const legalSettlements = new Set(interactive && !choosingRaider && wantsSettlement ? legalSettlementVertices(game, game.me, game.stage === "setup") : []);
  const legalCities = new Set(interactive && !choosingRaider && buildMode === "city" ? legalCityVertices(game, game.me) : []);
  const touchSelect=(event:React.MouseEvent<SVGSVGElement>)=>{
    camera.handlers.onClickCapture(event);
    if(event.isPropagationStopped()||!compact||!interactive||event.detail===0)return;
    const matrix=event.currentTarget.getScreenCTM();if(!matrix)return;
    const point=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse()),radius=24/Math.hypot(matrix.a,matrix.b);
    const choices:{kind:"edge"|"vertex";id:string;distance:number}[]=[];
    for(const id of legalRoads){const edge=board.edges.find(e=>e.id===id)!;choices.push({kind:"edge",id,distance:segmentDistance(point,vertices.get(edge.a)!,vertices.get(edge.b)!)});}
    for(const id of new Set([...legalSettlements,...legalCities])){const vertex=vertices.get(id)!;choices.push({kind:"vertex",id,distance:Math.hypot(point.x-vertex.x,point.y-vertex.y)});}
    const nearest=choices.filter(choice=>choice.distance<=radius).sort((a,b)=>a.distance-b.distance)[0];
    if(nearest){event.preventDefault();event.stopPropagation();if(!taps(event.target as Element))playSound("press");select(nearest.kind,nearest.id);}
  };
  const harbors=board.ports.map(port=>{
    const e=board.edges.find(x=>x.id===port.edge)!,a=vertices.get(e.a)!,b=vertices.get(e.b)!,mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
    const land=board.tiles.find(t=>t.vertices.includes(e.a)&&t.vertices.includes(e.b)),dx=mx-(land?.x??centerX),dy=my-(land?.y??centerY),len=Math.hypot(dx,dy)||1;
    const owned=game.buildings.some(building=>building.owner===game.me&&[e.a,e.b].includes(building.vertex));
    return {port,a,b,x:mx+dx/len*40,y:my+dy/len*40,owned,label:(port.kind==="any"?"3:1 any resource":"2:1 "+resourceMeta[port.kind].label)+(owned?" — your harbor":" — build on either linked corner")};
  });
  const shownPort=harbors.find(h=>h.port.edge===portInfo),portAt=(vertex:string)=>harbors.find(h=>h.a.id===vertex||h.b.id===vertex);
  const showPort=(edge:string)=>{setCandidate(null);setPortInfo(edge);};
  const choosing=choosingRaider||legalRoads.size+legalSettlements.size+legalCities.size>0;
  const myColor=game.players.find(p=>p.id===game.me)?.color;
  const candidateLegal=!!candidate && interactive && (candidate.kind==="tile" ? choosingRaider && candidate.id!==game.robberTile : candidate.kind==="edge" ? legalRoads.has(candidate.id) : legalSettlements.has(candidate.id)||legalCities.has(candidate.id));
  const selectionLabel=candidate?.kind==="tile"?"Move raider":candidate?.kind==="edge"?"Place road":buildMode==="city"?"Upgrade city":"Place settlement";
  return <><div className="board-tools" aria-label="Board view"><button aria-label="Zoom in" title="Zoom in" disabled={camera.zoom>=4} onClick={camera.zoomIn}><Plus/></button><button aria-label="Zoom out" title="Zoom out" disabled={camera.zoom<=1} onClick={camera.zoomOut}><Minus/></button><button aria-label="Fit whole island" title="Fit whole island" onClick={camera.fit}><Maximize/></button></div><div className="board-scroll"><svg ref={camera.svg} {...camera.handlers} onClickCapture={touchSelect} className={"board-svg"+(choosing?" choosing":"")} data-map-size={board.tiles.length} data-zoom={camera.zoom} viewBox={camera.viewBox} role="group" aria-label="Island board">
    <defs><filter id="tileShadow"><feDropShadow dx="0" dy="5" stdDeviation="5" floodOpacity=".22"/></filter><filter id="pieceShadow"><feDropShadow dx="0" dy="3" stdDeviation="2" floodOpacity=".35"/></filter></defs>
    {["shallows","beach"].map(layer=><g key={layer} className={layer} aria-hidden="true">{board.tiles.map(tile=><polygon key={tile.id} points={tile.vertices.map(v=>vertices.get(v)!.x+","+vertices.get(v)!.y).join(" ")}/>)}</g>)}
    <g className="tiles">{board.tiles.map(tile => {
      const pts = tile.vertices.map(v => vertices.get(v)!.x + "," + vertices.get(v)!.y).join(" "), robber = game.robberTile === tile.id, tileSelectable = choosingRaider && !robber;
      return <g key={tile.id} data-tile={tile.id} data-own-sound={tileSelectable && !compact || undefined} onClick={() => tileSelectable && select("tile", tile.id)} onKeyDown={e => { if (tileSelectable && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select("tile", tile.id); } }} className={(tileSelectable ? "selectable" : "")+(candidate?.id===tile.id?" selected-target":"")+(lit.includes(tile.id)?" producing":"")+(robber?" robbed":"")} role={tileSelectable ? "button" : undefined} tabIndex={tileSelectable ? 0 : undefined} aria-label={tileSelectable ? "Move the raider to " + tile.terrain + (tile.number ? " " + tile.number : "") + " at " + tile.q + ", " + tile.r : undefined}>
        <polygon points={pts} className={"hex " + terrainClass[tile.terrain]} filter="url(#tileShadow)"/><polygon points={pts} className="hex-rim"/>{tileSelectable && <polygon points={pts} className="raider-target"/>}
        <TerrainArt terrain={tile.terrain} x={tile.x} y={tile.y - 25} scale={.82}/>
        {tile.number && <g className={(tile.number === 6 || tile.number === 8) ? "hot-number" : "number-token"}><circle cx={tile.x} cy={tile.y + 15} r="19"/><text x={tile.x} y={tile.y + 19}>{tile.number}</text><text className="pips" x={tile.x} y={tile.y + 28}>{"•".repeat(6-Math.abs(7-tile.number))}</text></g>}
        {tileSelectable && <g className="ghost-raider" transform={raiderSpot(tile)}><RaiderPiece/></g>}
      </g>;
    })}</g>
    <g className="ports" aria-hidden="true">{harbors.map(({port,a,b,x,y,owned})=><g className={"harbor"+(owned?" owned":"")+(portInfo===port.edge?" linked":"")} key={port.edge}>
      <circle className="harbor-node-ring" cx={a.x} cy={a.y} r="7"/><circle className="harbor-node-ring" cx={b.x} cy={b.y} r="7"/><path className="harbor-pier" d={`M${a.x} ${a.y}L${x} ${y}L${b.x} ${b.y}`}/></g>)}</g>
    <g className="roads">{board.edges.map(e => { const a = vertices.get(e.a)!, b = vertices.get(e.b)!, road = game.roads.find(r => r.edge === e.id), p = road && game.players.find(x => x.id === road.owner), selectable = legalRoads.has(e.id); return <g key={e.id} data-spot={e.id} data-own-sound={selectable && !compact || undefined} className={(selectable ? "edge-selectable" : "")+(fresh.includes(e.id)?" fresh":"")+(candidate?.id===e.id?" selected-target":"")} role={selectable ? "button" : undefined} tabIndex={selectable ? 0 : undefined} aria-label={selectable ? "Legal road position" : undefined} onClick={() => selectable && select("edge", e.id)} onKeyDown={event => { if (selectable && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); select("edge", e.id); } }}>{selectable && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="edge-outline"/>}<line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="edge-hit"/>{selectable && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="edge-touch-hit"/>}{road && <><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="road-shadow"/><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="road-piece" style={{ stroke: p?.color }}/><line x1={a.x} y1={a.y-1.6} x2={b.x} y2={b.y-1.6} className="road-sheen"/></>}</g>})}</g>
    <g className="buildings">{board.vertices.map(v => { const b = game.buildings.find(x => x.vertex === v.id), p = b && game.players.find(x => x.id === b.owner), selectable = legalSettlements.has(v.id) || legalCities.has(v.id), label = buildMode === "city" ? "Upgrade this settlement to a city" : "Legal settlement position"; return <g key={v.id} data-spot={v.id} data-own-sound={selectable && !compact || undefined} transform={"translate(" + v.x + " " + v.y + ")"} className={(selectable ? "vertex-selectable"+(b?" upgradable":"") : "")+(fresh.includes(v.id)?" fresh":"")+(candidate?.id===v.id?" selected-target":"")+(!choosing&&portAt(v.id)?" harbor-corner":"")} role={selectable ? "button" : undefined} tabIndex={selectable ? 0 : undefined} aria-label={selectable ? label : undefined} onClick={() => { const port=portAt(v.id); if(selectable)select("vertex", v.id); else if(port&&!choosing)showPort(port.port.edge); }} onKeyDown={event => { if (selectable && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); select("vertex", v.id); } }}>{selectable && <circle r="18" className="vertex-outline"/>}<circle r="18" className="vertex-hit"/>{b && <BuildingPiece kind={b.kind} color={p?.color}/>}{selectable && <><g className="ghost-piece"><BuildingPiece kind={b ? "city" : "settlement"} color={myColor}/></g>{b && <path className="upgrade-arrow" d="M0-38 9-28H4v8h-8v-8h-5Z"/>}</>}</g>})}</g>
    {game.robberTile && (()=>{const tile=board.tiles.find(t=>t.id===game.robberTile);return tile&&<g className={"raider"+(choosingRaider?" lifted":"")} aria-hidden="true" style={{transform:raiderSpot(tile,"px")}}><RaiderPiece/></g>;})()}
  </svg>
  {/* Boats rock on a layer of their own, so the board under them is not redrawn. */}
  <svg className={"boats"+(choosing?" passive":"")} data-map-size={board.tiles.length} viewBox={camera.viewBox} role="group" aria-label="Harbors">{harbors.map(({port,x,y,owned,label},i)=><g key={port.edge} className={"harbor harbor-"+port.kind+(owned?" owned":"")} transform={`translate(${x} ${y})`}>
    <g className="harbor-marker" tabIndex={0} role="button" aria-label={label} onClick={()=>showPort(port.edge)} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();showPort(port.edge);}}}><rect className="harbor-hitbox" x="-22" y="-32" width="56" height="50"/><g className="harbor-boat" style={{"--i":i} as any}><path className="harbor-hull" d="M-21 5Q0 18 21 5L16 15H-16Z"/><path className="harbor-sail" d="M-2 3V-23L14 1Z"/><line className="harbor-mast" x1="-2" y1="-25" x2="-2" y2="7"/></g><circle className="harbor-badge" cx="18" cy="-15" r="16"/><text className="harbor-ratio" x="18" y="-18">{port.kind==="any"?"3:1":"2:1"}</text>{port.kind==="any"?<text className="harbor-any" x="18" y="-7">↔</text>:<g transform="translate(18 -7) scale(.22)" className="harbor-resource"><ResourceSymbol resource={port.kind}/></g>}</g></g>)}</svg></div>{/* It takes the place of the turn banner, under the thumb, so no spot on the island is ever covered. */}
  {candidateLegal && dock && createPortal(<div className="board-confirm" role="group" aria-label="Confirm board placement"><span role="status"><b>{selectionLabel}?</b></span>{clock}<button className="ribbon-no" aria-label="Cancel placement" onClick={()=>setCandidate(null)}><X/></button><button className="ribbon-yes" data-own-sound onClick={()=>{const chosen=candidate!;setCandidate(null);onSelect(chosen.kind,chosen.id);}}><Check/>Confirm</button></div>, dock)}{shownPort && (compact && dock ? createPortal(<div className="board-port-info" role="status"><Anchor/><span>{shownPort.label}</span>{compact&&clock}<button className="round-control" aria-label="Close harbor information" onClick={()=>setPortInfo(null)}><X/></button></div>, dock) : <div className="board-port-info" role="status"><Anchor/><span>{shownPort.label}</span><button className="round-control" aria-label="Close harbor information" onClick={()=>setPortInfo(null)}><X/></button></div>)}</>;
}

const raiderSpot=(tile:Board["tiles"][number],unit="")=>`translate(${tile.x+(tile.number?22:0)}${unit},${tile.y-(tile.number?6:0)}${unit})`;
function RaiderPiece(){return <><ellipse cy="19" rx="16" ry="5" className="raider-shadow"/><g className="raider-body"><path d="M0-22C-8-22-10-13-6-8-12-1-13 12-13 18h26c0-6-1-19-7-26C10-13 8-22 0-22Z"/><circle cx="-3" cy="-13" r="1.700"/><circle cx="3" cy="-13" r="1.700"/></g></>;}
function BuildingPiece({kind,color}:{kind:"settlement"|"city";color?:string}){return kind==="city"?<g className="building-piece city-piece"><rect x="-12" y="-5" width="23" height="15" rx="2" fill={color}/><path d="M-15-4 0-16 15-4Z" fill={color}/><rect x="5" y="-18" width="8" height="20" rx="1" fill={color}/><path d="M3-18 9-25 15-18Z" fill={color}/><rect className="piece-door" x="-4" y="2" width="6" height="8" rx="1"/></g>:<g className="building-piece settlement-piece"><rect x="-9" y="-3" width="18" height="13" rx="2" fill={color}/><path d="M-12-2 0-13 12-2Z" fill={color}/><rect className="piece-door" x="-3" y="3" width="6" height="7" rx="1"/></g>;}
function TradePanel({ game, me, offerGive, offerReceive, setOfferGive, setOfferReceive, counterOfferId, act, busy, close, skew }: any) {
  const active = game.players[game.turnIndex], myTurn = active?.id === game.me;
  const {counter,canPost,reason,tradingStage}=tradeDraftState(game,offerGive,offerReceive,counterOfferId);
  const rates=Object.fromEntries(RESOURCES.map(r=>[r,harborRate(game,me.id,r)])) as Record<Resource,number>;
  const bank=bankDeal(offerGive,offerReceive,rates,game.bank);
  const label=(resource:Resource)=>resourceMeta[resource].label;
  // Speaks up only when the cards look like a bank trade: at least one full set.
  const bankHint=!myTurn||counter||!bank.earned||bank.ready?"":bank.uneven?`Bank: ${label(bank.uneven)} goes ${rates[bank.uneven]} at a time`:bank.soldOut?`The bank is short of ${label(bank.soldOut)}`:bank.wanted<bank.earned?`Bank: pick ${bank.earned-bank.wanted}${bank.wanted?" more":""} to get`:`Bank: these buy ${bank.earned}, you picked ${bank.wanted}`;
  const canBank=!counter&&tradingStage&&myTurn&&bank.ready;
  const [,tick]=useState(0), wait=Math.ceil(offerWait(game,skew));
  useEffect(()=>{if(!wait)return;const timer=setInterval(()=>tick(n=>n+1),200);return()=>clearInterval(timer);},[wait>0]);
  const root=useRef<HTMLElement>(null);
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement;
    root.current?.querySelector<HTMLButtonElement>("header button")?.focus({preventScroll:true});
    return()=>{if(previous?.isConnected)previous.focus();else document.querySelector<HTMLButtonElement>(".action-trade")?.focus();};
  },[]);
  const done=()=>{setOfferGive(empty());setOfferReceive(empty());close();};
  return <section ref={root} className="trade-panel" aria-label="Trade composer">
    <header><b>{counter ? `Answer ${game.players.find((p:any)=>p.id===counter.from)?.name}` : myTurn ? "Trade" : `Offer ${active?.name} a trade`}</b><small>Tap cards to add them</small><button className="round-control" onClick={close} aria-label="Close trade" title="Close"><X/></button></header>
    <fieldset className="trade-grid" disabled={busy}>
      <TradeCardPicker way="get" title="You get" value={offerReceive} set={setOfferReceive} blocked={offerGive}/>
      <TradeCardPicker way="give" title="You give" value={offerGive} set={setOfferGive} limits={me.resources} blocked={offerReceive} rates={myTurn&&!counter?rates:undefined}/>
    </fieldset>
    <div className="trade-bottom"><span className="trade-validation" role="status">{bankHint||reason||(wait?`You can offer again in ${wait} s`:"")}</span>
      {!counter&&myTurn&&<button className="trade-confirm bank" data-own-sound disabled={busy||!canBank} title="Swap with the bank straight away" onClick={async()=>{if(await act("bankTrade",{give:offerGive,receive:offerReceive}))done();}}><Landmark/>Bank{bank.earned>1&&` · get ${bank.earned}`}</button>}
      <button className="trade-confirm players" disabled={busy||!canPost||wait>0} onClick={async()=>{if(await act("offerTrade",{give:offerGive,receive:offerReceive,target:counter?.from||(myTurn?null:active.id)}))done();}}>{wait?<span className="offer-wait" aria-hidden="true">{wait}</span>:counter||!myTurn?<Send/>:<Users/>}{counter?"Send counteroffer":myTurn?"Offer to players":`Offer to ${active?.name}`}</button></div>
  </section>;
}
function TradeCardPicker({ way, title, value, set, limits, blocked, rates }: {way:"get"|"give";title:string;value:Inventory;set:React.Dispatch<React.SetStateAction<Inventory>>;limits?:Inventory;blocked:Inventory;rates?:Record<Resource,number>}) {
  const change = (r:Resource,delta:number) => set(current=>changeTradeQuantity(current,r,delta,limits,blocked));
  return <section className={`trade-row ${way}`} aria-label={title}><div className="trade-way">{way==="get"?<ArrowDown/>:<ArrowUp/>}<b>{title}</b></div><div className="trade-card-row">{RESOURCES.map(r=>{
    const max=Math.min(95,limits?limits[r]:95), unavailable=max===0 || blocked[r]>0;
    return <div className={`trade-card-choice ${value[r]?"chosen":""}`} key={r}><button className={`mini-resource-card ${r}`} disabled={unavailable || value[r]>=max} onClick={()=>change(r,1)} aria-label={`Add ${resourceMeta[r].label} to ${title.toLowerCase()}`} title={resourceMeta[r].label}><ResourceGlyph resource={r}/>{value[r]>0 && <output className="chosen-count" aria-label={`${resourceMeta[r].label} quantity`}>{value[r]}</output>}</button>{value[r]>0?<button className="take-back" onClick={()=>change(r,-1)} aria-label={`Remove ${resourceMeta[r].label} from ${title.toLowerCase()}`}><Minus/></button>:rates&&max>=rates[r]&&!unavailable?<button className="trade-rate set" onClick={()=>change(r,rates[r])} aria-label={`Add ${rates[r]} ${resourceMeta[r].label} for one bank card`} title={`Add a set of ${rates[r]} for the bank`}>{rates[r]}:1</button>:<small className="trade-rate">{rates&&max>0?`${rates[r]}:1`:""}</small>}</div>;
  })}</div></section>;
}

function harborRate(game:PublicState, playerId:string, resource:Resource) {
  const ownedVertices = new Set(game.buildings.filter(b => b.owner === playerId).map(b => b.vertex));
  const kinds = game.board!.ports.filter(port => { const edge = game.board!.edges.find(e => e.id === port.edge)!; return ownedVertices.has(edge.a) || ownedVertices.has(edge.b); }).map(port => port.kind);
  return kinds.includes(resource) ? 2 : kinds.includes("any") ? 3 : 4;
}
function CardsPanel({ me, game, act, close, busy }: any) {
  const [chosen,setChosen]=useState<string|null>(null),[first,setFirst]=useState<Resource>("grain"),[second,setSecond]=useState<Resource>("ore");
  const myTurn=game.players[game.turnIndex]?.id===me.id;
  const canPlay=myTurn && ["roll","action"].includes(game.stage) && !game.mustMoveRobber && !game.freeRoads && !busy && !Object.keys(game.pendingDiscards||{}).length;
  const available=(card:string)=>me.devCards.filter((c:string)=>c===card).length-(me.newDevCards||[]).filter((c:string)=>c===card).length;
  const ready=(card:string)=>canPlay&&!me.playedDev&&available(card)>0&&(card!=="road_building"||legalRoadEdges(game,me.id).length>0);
  const kinds=[...new Set([...me.devCards,...(me.victoryCards?["victory"]:[])])] as string[];
  // These two ask a question first. Its place is kept from the start, so the window does not grow when one is chosen.
  const asks=kinds.filter(card=>(card==="plenty"||card==="monopoly")&&ready(card));
  const play=async(card:string)=>{if(card==="plenty"||card==="monopoly"){setChosen(card);return;}if(await act("playDev",{card}))close();};
  const selectionValid=chosen&&ready(chosen)&&(chosen!=="plenty"||RESOURCES.every(r=>game.bank[r]>=[first,second].filter(x=>x===r).length));
  return <Panel title="Progress cards" icon={<Layers/>} close={close}>
    <div className="dev-list">{kinds.map((card,i)=>{const count=card==="victory"?me.victoryCards:me.devCards.filter((c:string)=>c===card).length;
      const status=card==="victory"?"Counted in your score":available(card)===0?"Ready next turn":me.playedDev?"One card per turn":!myTurn?"Play on your turn":!ready(card)?"Not possible now":"Play";
      return <button key={card} className={chosen===card?"chosen":""} style={{"--i":i} as any} disabled={!ready(card)} data-own-sound={card==="knight"||card==="road_building"||undefined} onClick={()=>play(card)} aria-label={`${PROGRESS_CARDS[card].name}, ${count}. ${PROGRESS_CARDS[card].text}. ${status}`}><ProgressFace card={card}/>{count>1&&<span className="stack-count">{count}</span>}<small>{PROGRESS_CARDS[card].text}</small><em>{status}</em></button>;})}</div>
    {!kinds.length&&<div className="empty-panel"><Layers/>No progress cards yet</div>}
    {(chosen||asks.length>0)&&<div className={"dev-selection"+(chosen?"":" waiting")} aria-hidden={!chosen}><b>{chosen==="monopoly"?"Take all of one resource":"Take two cards"}</b><div className="dev-resource-options">{RESOURCES.map(r=><button disabled={chosen==="plenty"&&!game.bank[r]} aria-label={resourceMeta[r].label} aria-pressed={first===r} title={resourceMeta[r].label} key={r} className={"mini-resource-card "+r} onClick={()=>setFirst(r)}><ResourceGlyph resource={r}/></button>)}</div>{(chosen==="plenty"||asks.includes("plenty"))&&<div className={"dev-resource-options"+(chosen==="plenty"?"":" waiting")}>{RESOURCES.map(r=><button disabled={game.bank[r]<(first===r?2:1)} aria-label={"Second "+resourceMeta[r].label} aria-pressed={second===r} title={resourceMeta[r].label} key={r} className={"mini-resource-card "+r} onClick={()=>setSecond(r)}><ResourceGlyph resource={r}/></button>)}</div>}<button className="primary" data-own-sound disabled={!selectionValid} onClick={async()=>{if(await act("playDev",chosen==="plenty"?{card:chosen,a:first,b:second}:{card:chosen,resource:first}))close();}}>Play<ArrowRight/></button></div>}
  </Panel>;
}
function RulesPanel({ close, game }: {close: () => void; game: PublicState}) {
  const limit = discardLimit(game);
  const sections = [
    {id:"setup", icon:<Flag/>, title:"Starting settlements", content:<>
      <ol><li>Place a settlement on a glowing junction, then a road on one of its adjoining highlighted edges.</li><li>Everyone places once, then again in reverse order. {game.settings.coastalStarts?"Any free junction will do, by the sea and at harbors too.":"Both free settlements must touch three land tiles: no coast or harbor starts."}</li><li>Leave at least one empty junction between every pair of settlements, including your own. Your second settlement gives one resource from each neighboring productive tile.</li></ol>
      {!game.settings.coastalStarts&&<p>After setup, coastal settlements are allowed when connected to your roads. Starting inland is a house rule; the room owner can turn on Coastal starts instead.</p>}
    </>},
    {id:"turn", icon:<RotateCcw/>, title:"Your turn & resource production", content:<>
      <ol><li>Press Roll dice, bottom right. The matching tiles light up and every player collects from matching numbered tiles: one card per adjacent settlement, two per city.</li><li>Build and trade in any order, as often as you can pay. The same button then says End turn; press it when finished.</li></ol>
      <p>More dots on a number means it rolls more often. A 6 or 8 has five chances in 36; a 2 or 12 has one. The desert and the raider’s tile produce nothing.</p>
      <p>If the supply cannot pay all players for a resource, nobody receives that resource on that roll. If only one player is owed it, they receive what remains.</p>
    </>},
    {id:"build", icon:<Hammer/>, title:"Roads, settlements & cities", content:<>
      <p>Press Road, Settlement or City beside your hand, then pick a glowing spot. A faded button tells you what is missing when you press it. On phones, preview the position and tap Confirm to place it. Pinch or use + to zoom; drag to pan and Fit to see the whole island. Only legal locations are highlighted. Select the same piece again or press Escape to cancel.</p>
      <dl><dt>Road</dt><dd>Must extend your road network or touch your building. Another player’s settlement blocks extension through that junction.</dd><dt>Settlement</dt><dd>Must connect to your road and leave one empty junction before any other settlement or city.</dd><dt>City</dt><dd>Replaces one of your settlements. It produces two cards per adjacent matching tile and is worth two points total, not three.</dd></dl>
      <p>Each player has 15 roads, 5 settlements, and 4 cities. Upgrading a settlement returns that piece to your supply. The small number on a button shows pieces remaining, and the tiny cards under its name light up once you hold them.</p>
    </>},
    {id:"trade", icon:<Trade/>, title:"Player offers & counteroffers", content:<>
      <ol><li>Press Trade, or a card in your hand. The trade opens above your hand.</li><li>Tap cards in You get and You give to add them. Use − to take one back.</li><li>Press Offer to players. Offers appear over the sea, one open at a time, where others can accept, change or decline. On a phone, a mark on a player’s card shows their offer: tap the card to open or hide it.</li><li>Everyone who accepts shows up on your offer. Press the player you want to trade with. Nothing changes hands until you do.</li></ol>
      <p>On someone else’s turn, press Trade to make an offer to them. Everyone can see it, but only they can answer, and their yes completes the trade.</p>
      <p>You can change your answer while an offer is up, even after declining. Offers do not reserve cards.</p>
      <p>Both sides must contain cards, and the same resource cannot appear on both sides. You can only give cards you hold. A new offer replaces your previous offer, and there are {OFFER_WAIT_MS/1000} seconds between one offer and the next. Offers close after {OFFER_MS/1000} seconds, at the end of the turn, or when their owner can no longer pay.</p>
      <p>Every offer is written from your side: the green arrow is what you get, the red arrow is what you give.</p>
    </>},
    {id:"harbor", icon:<Anchor/>, title:"Harbors & supply exchanges", content:<>
      <p>The rate under each card in You give is what the bank charges you. Give one or more full sets, choose one card back for each set, and press Bank. Tap a rate to add a whole set. No other player needs to accept.</p>
      <div className="guide-rates"><span><b>4:1</b>No harbor</span><span><b>3:1</b>Any-resource harbor</span><span><b>2:1</b>Matching resource harbor</span></div>
      <p>A settlement or city at either of the two junctions connected to a harbor’s piers unlocks its rate. A road alone does not. The best rate applies automatically; a specialist harbor only discounts the resource on its sail.</p>
      <p>You can mix resources in one trade: four timber and four clay buy any two other cards. You must be in your action phase, and the bank must still hold what you choose.</p>
    </>},
    {id:"seven", icon:<Shield/>, title:"Seven, discarding & the raider", content:<>
      <p>You may hold any number of cards. Only a rolled 7 makes everyone with more than {limit} resource cards discard half, rounded down: {limit+1} cards means discard {Math.floor((limit+1)/2)}.</p>
      <p>The limit is {automaticDiscardLimit(4)} for up to 4 players, {automaticDiscardLimit(6)} for 5 or 6, and {automaticDiscardLimit(8)} for 7 or 8, unless the room owner sets another number.</p>
      <ol><li>Choose exactly the required number in the discard window. Use + and − to adjust, then confirm.</li><li>After all discards, the active player clicks a different land tile to move the raider.</li><li>If opponents there have cards, select whom to steal one random resource from. With one eligible opponent, the choice is automatic.</li></ol>
      <p>The raider blocks production on its tile. A Knight moves the raider but does not trigger discards. Progress cards never count toward your resource-card limit.</p>
      {game.settings.friendlyRobber && <p>Friendly raider is on: opponents with two or fewer visible points are protected from theft.</p>}
    </>},
    {id:"progress", icon:<Layers/>, title:"Progress cards", content:<div className="guide-cards">
      <p>Press Card to buy one for one grain, one wool, and one ore. Your cards sit at the end of your hand; press them to play one. Newly drawn action cards wait until your next turn. Play at most one per turn, before or after rolling.</p>
      <dl><dt><ProgressArt card="knight"/>Knight</dt><dd>Move the raider, steal if possible, and add one to your army.</dd><dt><ProgressArt card="road_building"/>Road building</dt><dd>Place up to two legal roads without paying. Before rolling, finish these placements first. Ending your action phase forfeits unused free roads.</dd><dt><ProgressArt card="plenty"/>Year of plenty</dt><dd>Choose two available supply cards. You may choose the same resource twice if two remain.</dd><dt><ProgressArt card="monopoly"/>Monopoly</dt><dd>Choose a resource; take all of that type from the other players.</dd><dt><ProgressArt card="victory"/>Victory point</dt><dd>Counts immediately and stays hidden from opponents until the game ends. Your own displayed score already includes it.</dd></dl>
    </div>},
    {id:"score", icon:<Crown/>, title:"Scoring & winning", content:<>
      <p>Reach {game.settings.targetPoints} points on your own turn to win.</p>
      <dl><dt>Settlement / city</dt><dd>1 / 2 points per building.</dd><dt>Longest road</dt><dd>2 points for the longest continuous route of at least 5 roads. Branches do not all add together; opponents’ buildings break a route.</dd><dt>Largest army</dt><dd>2 points for the most played Knights, with at least 3 required.</dd><dt>Hidden victory cards</dt><dd>1 point each.</dd></dl>
      <p>An award’s current holder keeps it on a tie. Without a current holder among the leaders, tied players do not receive the award.</p>
    </>},
    {id:"controls", icon:<Users/>, title:"Controls, rooms & connection", content:<>
      <p>Bottom left is your hand, bottom right is what you can do, and the ribbon above says what happens next. Use Tab to move through controls, Enter or Space to activate highlighted board targets, and Escape to close a panel or cancel building. Discard selection must be completed.</p>
      <p>Each player’s panel shows points on the ribbon, then resource cards, progress cards, knights played and longest route. Other players’ card types stay hidden. On a narrow screen, the speech bubble opens the log and chat.</p>
      <p>Share the room code to invite friends. Ownership transfers to another connected player when the owner leaves. A playing seat is retained so it can reconnect using the same browser.</p>
      <p>While reconnecting, game actions are locked until the last move is confirmed. Retry checks the connection; it does not repeat a purchase or build.</p>
      <p>{game.settings.turnTimer ? "The turn clock is " + game.settings.turnTimer + " seconds. Expired setup placements, rolls, raider moves, and discards are completed automatically; unused actions are skipped." : "Practice has no turn clock."} Disconnection is detected after roughly 90 seconds.</p>
      <p>Someone who misses a turn is marked away. Their pieces and cards stay, but they collect nothing new and each of their turns passes after {AWAY_SECONDS} seconds. Any play, or “I’m back”, brings them back at once.</p>
    </>},
    {id:"maps", icon:<Landmark/>, title:"Map sizes & house rules", content:<>
      <p>Sizes are recommendations, not restrictions. Cove has 19 land tiles; Island 24; Province 30; Realm 37; Dominion 44; Grand 52. All layouts are connected for roads: there are no ships or bridges.</p>
      <p>Balanced separates 6/8 tiles and checks inland starts and resource distribution. Spiral uses a familiar token sequence with relaxed balance. Wild is an unchecked shuffle.</p>
      <p>{game.settings.coastalStarts?"Coastal starts are on, so free settlements can touch the sea.":"Free settlements must be inland."} Five–six players get larger card supplies, and seven–eight use a further custom expansion. Turns remain sequential at every player count.</p>
      <p>The room owner picks the points needed to win, from {TARGET_POINTS.min} to {TARGET_POINTS.max}, and the turn clock.</p>
    </>},
  ];
  const myColor = game.players.find(p=>p.id===game.me)?.color;
  const initial = game.mustMoveRobber ? "seven" : game.stage === "setup" ? "setup" : "turn";
  return <Panel title="Game guide" icon={<BookOpen/>} close={close} className="guide-panel">
    <div className="guide-goal"><Crown/><strong>{game.settings.targetPoints} points to win</strong><span>On your turn</span></div>
    <section className="guide-costs" aria-label="Building costs">{[
      {name:"Road",piece:<PieceIcon kind="road" color={myColor}/>,cost:{lumber:1,brick:1}},
      {name:"Settlement",piece:<PieceIcon kind="settlement" color={myColor}/>,cost:{lumber:1,brick:1,grain:1,wool:1}},
      {name:"City",piece:<PieceIcon kind="city" color={myColor}/>,cost:{grain:2,ore:3}},
      {name:"Progress",piece:<Layers/>,cost:{grain:1,wool:1,ore:1}},
    ].map(item=><div key={item.name}><span className="guide-piece">{item.piece}</span><b>{item.name}</b><BuildCost cost={item.cost}/></div>)}</section>
    <div className="guide-resources" aria-label="Resource symbols">{RESOURCES.map(r=><span key={r} className={r}><ResourceGlyph resource={r}/>{resourceMeta[r].label}</span>)}</div>
    <div className="guide-topics">{sections.map(section=><details key={section.id} open={section.id===initial}><summary>{section.icon}<span>{section.title}</span><ChevronRight/></summary><div className="guide-topic-body">{section.content}</div></details>)}</div>
  </Panel>;
}
function Panel({ title, icon, close, children, className = "" }: any) {
  const opener=useRef<HTMLElement|null>(typeof document!=="undefined"?document.activeElement as HTMLElement:null);
  return <AccessibleDialog.Root open onOpenChange={open=>{if(!open)close();}}><AccessibleDialog.Portal><AccessibleDialog.Overlay className="panel-backdrop"/><AccessibleDialog.Content className={"side-panel accessible-panel "+className} aria-describedby={undefined} onCloseAutoFocus={event=>{event.preventDefault();if(opener.current?.isConnected)opener.current.focus();else document.querySelector<HTMLButtonElement>(".table-tools button")?.focus();}}><header>{icon}<AccessibleDialog.Title asChild><h2>{title}</h2></AccessibleDialog.Title><AccessibleDialog.Close asChild><button className="round-control" aria-label="Close panel"><X/></button></AccessibleDialog.Close></header><div className="panel-body">{children}</div></AccessibleDialog.Content></AccessibleDialog.Portal></AccessibleDialog.Root>;
}
function inventoryText(i:Inventory){return RESOURCES.filter(r=>i[r]).map(r=>`${i[r]} ${resourceMeta[r].label}`).join(", ")||"nothing"}
function BuildCost({ cost }: { cost:Partial<Inventory> | string }) {
  if (typeof cost === "string") return <small>{cost}</small>;
  return <small className="build-cost" aria-label={inventoryText(cost as Inventory)}>{RESOURCES.filter(r=>cost[r]).map(r=><i className={r} key={r} title={resourceMeta[r].label}><ResourceGlyph resource={r}/>{cost[r]!>1 && <b>{cost[r]}</b>}</i>)}</small>;
}
function ActionButton({ kind, game, icon, label, onClick, active, stock }: {kind:Buy;game:PublicState;icon:React.ReactNode;label:string;onClick:()=>void;active:boolean;stock:number}) {
  const blocked=buyBlocked(game,kind),me=game.players.find(p=>p.id===game.me)!,cost:Partial<Inventory>=COSTS[kind];
  // Stays clickable while unavailable, so a tap explains what is missing instead of doing nothing.
  return <button className={`action-button ${active?"selected":""}`} data-build={kind} aria-disabled={!!blocked&&!active} aria-pressed={active} aria-label={PIECE_NAMES[kind]+(blocked?", unavailable: "+blocked:"")} data-tip={blocked||`${PIECE_NAMES[kind]}: pay ${inventoryText({...empty(),...cost})}`} onClick={onClick}>
    <span className="action-icon">{icon}</span><span className="action-stock" title={kind==="card"?"Left in the deck":"Pieces left"}>{stock}</span><b>{label}</b>
    <span className="action-cost" aria-hidden="true">{RESOURCES.flatMap(r=>Array.from({length:cost[r]||0},(_,i)=><i key={r+i} className={`${r} ${me.resources[r]>i?"have":""}`}><ResourceGlyph resource={r}/></i>))}</span>
  </button>;
}
function TurnTimer({ started, seconds }: { started:number; seconds:number }) { const [now,setNow]=useState(Date.now()); useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t)},[]); const left=Math.max(0,seconds-Math.floor((now-started)/1000)); return <span className={left<20?"turn-timer low":"turn-timer"}><Timer/>{Math.floor(left/60)}:{String(left%60).padStart(2,"0")}</span>; }
function scoreOf(game: PublicState, id:string){return game.buildings.filter(b=>b.owner===id).reduce((n,b)=>n+(b.kind==="city"?2:1),0)+(game.longestRoadOwner===id?2:0)+(game.largestArmyOwner===id?2:0)+(game.players.find(p=>p.id===id)?.victoryCards||0)}
function Logo(){return <span className="logo-mark"><Anchor/></span>}
