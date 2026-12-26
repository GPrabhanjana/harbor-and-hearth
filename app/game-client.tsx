"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MAP_SIZES, MAP_SHAPES, MAP_SIZE_KEYS, MAP_SHAPE_KEYS, recommendMap, type MapSize, type MapShape } from "@/lib/game";
import { RoomClient, type Connection } from "@/lib/room-client";
import { createRoom, forgetRoom, joinRoom, newToken, openLink, savedRoom, type Entry, type RoomLink } from "@/lib/room-link";
import {useCompactLayout,useAppViewport} from "./use-mobile";
import {useBoardCamera} from "./use-board-camera";
import {segmentDistance} from "@/lib/board-camera";
import { handEntries, changeTradeQuantity, tradeDraftState, CARD_FEEDBACK_MS, CARD_MOTION_MS, CARD_STAGGER_MS } from "@/lib/ui-state";
import { Dialog as AccessibleDialog, Popover as AccessiblePopover } from "radix-ui";
import { Anchor, ArrowLeftRight as Trade, ArrowRight, BookOpen, Building2, Check, Copy, Crown, DoorOpen, Hammer, Landmark, MessageCircle, Minus, Plus, Send, Shield, Sparkles, Swords, Timer, TreePine, Users, X, Menu, RotateCcw, ChevronRight, Layers, Home, Flag } from "lucide-react";
import { applyAction, foundingCapacity, resolveSeven, createBoard, legalCityVertices, legalRoadEdges, legalSettlementVertices, type Board, type GameState, type Inventory, type PublicState, type Resource, type ResourceEvent } from "@/lib/game";

const RESOURCES: Resource[] = ["lumber", "brick", "grain", "wool", "ore"];
const resourceMeta: Record<Resource, { label: string; color: string }> = {
  lumber: { label: "Timber", color: "#32684a" }, brick: { label: "Clay", color: "#a44d38" }, grain: { label: "Grain", color: "#d6a832" }, wool: { label: "Wool", color: "#77a95b" }, ore: { label: "Ore", color: "#68717a" },
};
const terrainClass: Record<string, string> = { lumber: "terrain-lumber", brick: "terrain-brick", grain: "terrain-grain", wool: "terrain-wool", ore: "terrain-ore", desert: "terrain-desert" };
type Session = { code: string; token: string; playerId: string };
type BuildMode = "road" | "settlement" | "city" | null;
const empty = (): Inventory => ({ lumber: 0, brick: 0, grain: 0, wool: 0, ore: 0 });

export default function GameClient() {
  useAppViewport();
  const [session,setSession]=useState<Session|null>(null),[game,setGame]=useState<PublicState|null>(null),[screen,setScreen]=useState<"home"|"join">("home");
  const [name,setName]=useState(""),[joinCode,setJoinCode]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[toast,setToast]=useState("");
  const [connection,setConnection]=useState<Connection>("connecting"),[detail,setDetail]=useState(""),[reachable,setReachable]=useState(true),[saved,setSaved]=useState<Session|null>(null);
  const client=useRef<RoomClient|null>(null),linkRef=useRef<RoomLink|null>(null),gameRef=useRef<PublicState|null>(null),entryLock=useRef(false),entryKeys=useRef<Record<string,string>>({});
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
      persist(await joinRoom(code,name,key,seat));forgetKey();
    }catch(e){
      const refused=(e as {status?:number}).status;
      if(refused===409)forgetKey();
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
    const link=linkRef.current?.code===session.code?linkRef.current:openLink(session.code);linkRef.current=link;
    const transport=new RoomClient(session,gameRef.current?.code===session.code?gameRef.current:null,{
      state:state=>{if(!state.players.some(p=>p.id===state.me))return;gameRef.current=state;setGame(state);},
      connection:(value,reason)=>{setConnection(value);setDetail(reason);},busy:setBusy,error:setError,
      recovered:type=>{if(type==="leave"){if(gameRef.current?.status==="lobby")forgetSeat(session.code);returnHome();}},
      ended:message=>{forgetSeat(session.code);returnHome();setError(message);}
    },request=>link.send(request));
    link.events={changed:revision=>transport.notify(revision),closed:()=>transport.observer.ended?.("The host closed this room."),reachable:setReachable};
    client.current=transport;setConnection("connecting");setDetail("");setReachable(true);
    let cancelled=false,timer:ReturnType<typeof setTimeout>;
    const poll=async()=>{await transport.synchronize();if(!cancelled)timer=setTimeout(poll,transport.connection==="connected"&&!link.hosting?5000:2200);};
    void poll();
    const wake=()=>{if(!document.hidden)void transport.synchronize();};
    window.addEventListener("online",wake);document.addEventListener("visibilitychange",wake);
    return()=>{cancelled=true;clearTimeout(timer);transport.stop();link.close();if(linkRef.current===link)linkRef.current=null;if(client.current===transport)client.current=null;window.removeEventListener("online",wake);document.removeEventListener("visibilitychange",wake);};
  },[session]);
  // Closing the host's tab stops the game for everyone, so ask first.
  const others=!!game&&game.status!=="finished"&&game.players.some(p=>p.id!==game.me&&p.connected);
  useEffect(()=>{
    if(!session||!others||!linkRef.current?.hosting)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();};
    window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);
  },[session,others]);
  const act=useCallback(async(type:string,data:any={})=>await client.current?.action(type,data)||false,[]);
  const returnHome=()=>{
    client.current?.stop();client.current=null;gameRef.current=null;
    history.replaceState({},"",location.pathname);setSession(null);setGame(null);setBusy(false);setError("");setScreen("home");
  };
  const leave=async()=>{
    if(!session)return;
    if(linkRef.current?.hosting){
      // The host's seat is the room: leaving the lobby ends it, leaving a game pauses it until they resume.
      if(game?.status==="lobby"){linkRef.current.close(true);forgetSeat(session.code);}
      returnHome();return;
    }
    if(!await act("leave"))return;
    if(game?.status==="lobby")forgetSeat(session.code);
    returnHome();
  };
  const resume=()=>{if(saved){setError("");history.replaceState({},"","?room="+saved.code);setSession(saved);}};

  const connectionNotice=session&&connection!=="connected"?<div className="connection-banner" role="status"><span className="connection-dot"/>{connection==="connecting"?"Connecting…":(detail||"Reconnecting")+" · your seat is saved"}<button onClick={()=>void client.current?.synchronize()}>Retry</button><button onClick={returnHome}>Home</button></div>:session&&!reachable?<div className="connection-banner" role="status"><span className="connection-dot"/>New players can't join right now. Reconnecting…</div>:null;
  if(session&&!game)return <main className="reconnect-screen"><Anchor/><h1>Reconnecting</h1>{connectionNotice}{error&&<p role="alert">{error}</p>}</main>;
  if(!game||!session)return <Landing screen={screen} setScreen={setScreen} name={name} setName={setName} joinCode={joinCode} setJoinCode={setJoinCode} createRoom={()=>enter(false)} joinRoom={()=>enter(true)} busy={busy} error={error} saved={saved} resume={resume}/>;
  const disabled=busy||connection!=="connected";
  return <>{connectionNotice}{game.status==="lobby"?<Lobby game={game} act={act} leave={leave} busy={disabled} error={error} toast={toast} setToast={setToast}/>:<GameTable game={game} act={act} busy={disabled} error={error} clearError={()=>setError("")} leave={leave}/>}</>;
}
type TableAction = (type: string, data?: any) => Promise<boolean>;
function GameTable({ game, act, busy, error = "", clearError, leave, preview = false, resetPreview }: {
  game: PublicState; act: TableAction; busy: boolean; error?: string; clearError: () => void;
  leave: () => void; preview?: boolean; resetPreview?: (shape?: string, size?: string) => void;
}) {
  const [mode, setMode] = useState<BuildMode>(null);
  const compact=useCompactLayout();

  const [robberChoice,setRobberChoice]=useState<{tile:string;victims:string[]}|null>(null);
  const [panel, setPanel] = useState<"trade" | "cards" | "rules" | null>(null);
  const [menu, setMenu] = useState(false), [social, setSocial] = useState(false);
  const [chatText, setChatText] = useState(""), [notice, setNotice] = useState("");
  const [give, setGive] = useState<Resource>("lumber"), [receive, setReceive] = useState<Resource>("brick");
  const [offerGive, setOfferGive] = useState<Inventory>(empty), [offerReceive, setOfferReceive] = useState<Inventory>(empty);
  const [tab, setTab] = useState<"players" | "harbor">("players"), [counterId, setCounterId] = useState<string | null>(null);
  const logs = useRef<HTMLDivElement>(null), followLog = useRef(true);
  const [discardReceipt, setDiscardReceipt] = useState<Inventory | null>(null);
  const discardLock = useRef(false);
  const owed = game.pendingDiscards?.[game.me] || 0;
  const waitingDiscards = Object.keys(game.pendingDiscards || {}).length > 0;
  const discardOpen = owed > 0 || discardReceipt !== null;
  useEffect(() => { if (waitingDiscards) { setMode(null); setPanel(null); setMenu(false); } }, [waitingDiscards]);
  const confirmDiscard = async (cards: Inventory) => {
    if (discardLock.current) return false;
    discardLock.current = true;
    try { const ok = await act("discard",{cards}); if (ok) setDiscardReceipt(cards); return ok; }
    finally { discardLock.current = false; }
  };
  const finishDiscard = useCallback(() => { setDiscardReceipt(null); if (preview) void act("previewNextDiscard"); }, [preview,act]);
  const me = game.players.find(p => p.id === game.me)!, active = game.players[game.turnIndex];
  const myTurn = active?.id === game.me, canAct = myTurn && game.stage === "action" && !game.mustMoveRobber && !busy;
  useEffect(() => { setMode(null); setPanel(null); setCounterId(null); }, [game.turnIndex, game.mustMoveRobber, game.settings.mapShape, game.settings.mapSize]);
  useEffect(()=>{setRobberChoice(null);},[game.turnIndex,game.mustMoveRobber]);
  useEffect(()=>{if(myTurn&&game.freeRoads>0)setMode("road");},[myTurn,game.freeRoads]);
  useEffect(() => { if (logs.current && followLog.current) logs.current.scrollTop = logs.current.scrollHeight; }, [game.log.at(-1)?.id, social]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(""), 2200); return () => clearTimeout(timer); }, [notice]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setPanel(null); setMenu(false); setSocial(false); setMode(null); } };
    window.addEventListener("keydown", escape); return () => window.removeEventListener("keydown", escape);
  }, []);
  const afford = (cost: Partial<Inventory>) => RESOURCES.every(r => me.resources[r] >= (cost[r] || 0));
  const chooseMode = (next: BuildMode) => { setPanel(null); setMode(current => current === next ? null : next); };
  const openTrade = (resource?: Resource) => { setSocial(false); setMode(null); setCounterId(null); setTab("players"); if (resource) { setOfferGive({...empty(),[resource]:1}); setOfferReceive(empty()); } setPanel(panel === "trade" && !resource ? null : "trade"); };
  const counterTrade = (offer: PublicState["offers"][number]) => {
    setSocial(false); setMode(null); setOfferGive({...offer.receive}); setOfferReceive({...offer.give});
    setCounterId(offer.id); setTab("players"); setPanel("trade");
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
    else if (kind === "edge" && (mode === "road" || game.stage === "setup" && game.setupPending === "road")) { action = "buildRoad"; data = {edge:id}; }
    else if (kind === "vertex" && (mode === "settlement" || game.stage === "setup" && game.setupPending === "settlement")) { action = "buildSettlement"; data = {vertex:id}; }
    else if (kind === "vertex" && mode === "city") { action = "buildCity"; data = {vertex:id}; }
    if (action && await act(action, data)) setMode(action==="buildRoad"&&game.freeRoads>1?"road":null);
  };
  const sendChat = async () => { const draft = chatText, value = draft.trim(); if (value && await act("chat", {text:value})) setChatText(current => current === draft ? "" : current); };
  const prompt = game.status === "finished" ? "Game over" : waitingDiscards ? (owed ? "Discard " + owed + " cards" : "Waiting for discards") : game.mustMoveRobber ? "Move the raider" : game.stage === "setup" ? (game.setupPending === "settlement" ? "Place an inland settlement" : "Place a road") : mode ? `Place a ${mode}` : game.stage === "roll" ? "Roll the dice" : "Build or trade, then end turn";
  const setupMode = game.stage === "setup" ? game.setupPending : null;
  const socialContents=<>
        <div className="players-heading"><span><Users/>{game.players.length}</span><span title="Points to win"><Crown/>{game.settings.targetPoints}</span><button className="round-control social-close" aria-label="Close players and chat" onClick={() => setSocial(false)}><X/></button></div>
        <div className="table-players">{game.players.map(p => <div className={`table-player ${p.id === active?.id ? "current" : ""}`} key={p.id} style={{"--player":p.color} as any}><div className="avatar" style={{background:p.color}}>{p.name[0]}<i className={p.connected ? "online" : "offline"}/></div><div className="player-info"><strong>{p.name}{p.id === game.me && <small>you</small>}{p.id === game.ownerId && <Crown className="owner-crown"/>}</strong><PlayerCounts game={game} player={p}/>{!!game.pendingDiscards?.[p.id] && <span className="player-discarding"><Layers/>{game.pendingDiscards[p.id]} to discard</span>}</div>{p.id === active?.id && <ChevronRight className="active-arrow"/>}</div>)}</div>
        <TradeOffers game={game} act={act} busy={busy} onCounter={counterTrade}/>
        <section className="table-chat"><header><MessageCircle/><span>Chat</span></header><div className="table-log" ref={logs} onScroll={event => { const el=event.currentTarget; followLog.current=el.scrollHeight-el.scrollTop-el.clientHeight<40; }}>{game.log.map(item => <div key={item.id} className={item.kind === "chat" ? "message" : "game-event"}>{item.kind === "chat" && <b style={{color:game.players.find(p => p.id === item.playerId)?.color}}>{game.players.find(p => p.id === item.playerId)?.name}</b>}<span>{item.text}</span></div>)}</div><form className="table-compose" onSubmit={e => { e.preventDefault(); sendChat(); }}><input aria-label="Table chat" value={chatText} onChange={e => setChatText(e.target.value)} placeholder="Message…" maxLength={220}/><button aria-label="Send message" disabled={!chatText.trim() || busy}><Send/></button></form></section>

  </>;
  const tradeContents=<TradePanel game={game} me={me} give={give} receive={receive} setGive={setGive} setReceive={setReceive} offerGive={offerGive} offerReceive={offerReceive} setOfferGive={setOfferGive} setOfferReceive={setOfferReceive} tab={tab} setTab={setTab} counterOfferId={counterId} act={async(type:string,data:any)=>{const ok=await act(type,data);if(ok)setNotice(type==="offerTrade"?"Offer posted":"Exchange complete");return ok;}} busy={busy} close={()=>setPanel(current=>current==="trade"?null:current)}/>;
  return <main className={`table-shell ${panel === "trade" ? "is-trading" : ""}`}>
    <AccessiblePopover.Root open={menu} onOpenChange={setMenu}>
    <header className="table-header" inert={discardOpen}>
      <div className="table-brand"><AccessiblePopover.Trigger asChild><button className="round-control" aria-label="Game menu" title="Menu"><Menu/></button></AccessiblePopover.Trigger><a href="/" className="table-wordmark"><Anchor/><span>Harbor <i>&</i> Hearth</span></a></div>
      <div className="table-turn" role="status"><i style={{background:active?.color}}/><span><b>{myTurn ? "Your turn" : active?.name}</b><small>{prompt}</small></span>{game.settings.turnTimer > 0 && !waitingDiscards && <TurnTimer started={game.turnStartedAt} seconds={game.settings.turnTimer}/>}</div>
      <div className="table-header-actions">
        {preview ? <span className="preview-badge">Practice</span> : <button className="invite-control" title="Copy invite link" onClick={async () => { try { await navigator.clipboard.writeText(location.href); setNotice("Invite copied"); } catch { setNotice(`Room: ${game.code}`); } }}><span>{game.code}</span><Copy/></button>}
        <button className="round-control social-toggle" aria-label="Players and chat" title="Players & chat" aria-expanded={social} onClick={() => setSocial(!social)}><Users/>{game.offers.length>0 && <i className="notification-dot"/>}</button>
        <button className="round-control" aria-label="How to play" title="How to play" onClick={() => setPanel("rules")}><BookOpen/></button>
      </div>
    </header>
    <AccessiblePopover.Portal><AccessiblePopover.Content className="table-menu popover-menu" side="bottom" align="start" sideOffset={8} collisionPadding={12} aria-label="Game menu" onCloseAutoFocus={event=>{if(panel)event.preventDefault();}}>
      {preview && <><label>Island<select aria-label="Preview island shape" value={game.settings.mapShape} onChange={e => resetPreview?.(e.target.value, game.settings.mapSize)}>{MAP_SHAPE_KEYS.map(s=><option key={s} value={s}>{MAP_SHAPES[s].label}</option>)}</select></label><label>Size<select aria-label="Preview island size" value={game.settings.mapSize} onChange={e => resetPreview?.(game.settings.mapShape, e.target.value)}>{MAP_SIZE_KEYS.map(s=><option key={s} value={s}>{MAP_SIZES[s].label} · {MAP_SIZES[s].tiles} · {MAP_SIZES[s].players}p</option>)}</select></label><button disabled={waitingDiscards} onClick={() => { void act("previewSeven"); setMenu(false); }}><Layers/>Try a seven</button><button onClick={() => { resetPreview?.(game.settings.mapShape, game.settings.mapSize); setMenu(false); }}><RotateCcw/>Reset practice</button></>}

      <button onClick={() => { setPanel("rules"); setMenu(false); }}><BookOpen/>How to play</button><button onClick={leave}><DoorOpen/>{preview ? "Main menu" : "Leave table"}</button>
    </AccessiblePopover.Content></AccessiblePopover.Portal>
    </AccessiblePopover.Root>
    <div className="table-layout" inert={discardOpen}>
      <aside className="build-rail" aria-label="Build and trade">
        <ActionButton icon={<PieceIcon kind="road"/>} label="Road" cost={{lumber:1,brick:1}} stock={me.roadsLeft} active={mode === "road" || setupMode === "road"} disabled={!(canAct || myTurn && game.freeRoads>0 && !game.mustMoveRobber && !busy) || me.roadsLeft < 1 || (!game.freeRoads && !afford({lumber:1,brick:1})) || !legalRoadEdges(game, game.me).length} onClick={() => chooseMode("road")}/>
        <ActionButton icon={<PieceIcon kind="settlement"/>} label="Settlement" cost={{lumber:1,brick:1,grain:1,wool:1}} stock={me.settlementsLeft} active={mode === "settlement" || setupMode === "settlement"} disabled={!canAct || me.settlementsLeft < 1 || !afford({lumber:1,brick:1,grain:1,wool:1}) || !legalSettlementVertices(game,game.me,false).length} onClick={() => chooseMode("settlement")}/>
        <ActionButton icon={<PieceIcon kind="city"/>} label="City" cost={{grain:2,ore:3}} stock={me.citiesLeft} active={mode === "city"} disabled={!canAct || me.citiesLeft < 1 || !afford({grain:2,ore:3}) || !legalCityVertices(game,game.me).length} onClick={() => chooseMode("city")}/>
        <ActionButton icon={<Layers/>} label="Progress cards" cost={{grain:1,wool:1,ore:1}} stock={me.devCardCount} active={panel === "cards"} onClick={() => { setMode(null); setPanel("cards"); }}/>
        <div className="rail-rule"/>
        <button className={`rail-trade ${panel === "trade" ? "selected" : ""}`} title="Trade" aria-label="Open trade" aria-pressed={panel === "trade"} onClick={() => openTrade()}><Trade/><span>Trade</span></button>
        <button className="rail-help round-control" aria-label="Building costs and rules" title="Rules & costs" onClick={() => setPanel("rules")}><BookOpen/></button>
      </aside>
      <section className="table-center" aria-label="Game table">
        <div className="table-board board-stage"><div className="sea-glow"/><BoardView board={game.board!} game={game} onSelect={move} interactive={myTurn && !waitingDiscards && !busy && game.status === "playing"} buildMode={mode}/><DiceTray dice={game.dice} canRoll={myTurn && game.stage === "roll" && !game.mustMoveRobber && !game.freeRoads} busy={busy} onRoll={() => act("roll")}/>
          <div className="island-caption"><Anchor/><span>{MAP_SHAPES[game.settings.mapShape || "classic"].label+" · "+game.board!.tiles.length}</span></div>
          <CardFeedback game={game}/>
        </div>
        {panel === "trade" && !compact ? tradeContents :
        <footer className="table-hand-zone"><HandCount count={me.resourceCount}/><ResourceHand resources={me.resources} onTrade={openTrade}/><button className="end-turn" title={game.stage === "roll" && myTurn ? "Roll the dice" : "End turn"} aria-label={game.stage === "roll" && myTurn ? "Roll the dice" : "End turn"} disabled={!myTurn || busy || game.mustMoveRobber || game.freeRoads>0 && game.stage==="roll" || !["roll","action"].includes(game.stage)} onClick={() => { setMode(null); act(game.stage === "roll" ? "roll" : "endTurn"); }}><ArrowRight/><span>{game.stage === "roll" && myTurn ? "Roll" : "End turn"}</span></button></footer>}
      </section>
      {!compact && <aside className="table-social" aria-label="Players and chat">{socialContents}</aside>}
    </div>
    {compact && <AccessibleDialog.Root open={social && !discardOpen} onOpenChange={setSocial}><AccessibleDialog.Portal><AccessibleDialog.Overlay className="mobile-sheet-backdrop"/><AccessibleDialog.Content className="table-social mobile-social-sheet" aria-describedby={undefined} onCloseAutoFocus={event=>{event.preventDefault();if(panel!=="trade")document.querySelector<HTMLButtonElement>(".social-toggle")?.focus();}}><AccessibleDialog.Title className="sr-only">Players and chat</AccessibleDialog.Title>{socialContents}</AccessibleDialog.Content></AccessibleDialog.Portal></AccessibleDialog.Root>}
    {compact && <AccessibleDialog.Root open={panel==="trade" && !discardOpen} onOpenChange={open=>{if(!open)setPanel(null);}}><AccessibleDialog.Portal><AccessibleDialog.Overlay className="mobile-sheet-backdrop"/><AccessibleDialog.Content className="mobile-trade-sheet" aria-describedby={undefined} onCloseAutoFocus={event=>{event.preventDefault();document.querySelector<HTMLButtonElement>(".rail-trade")?.focus();}}><AccessibleDialog.Title className="sr-only">Trade</AccessibleDialog.Title>{tradeContents}</AccessibleDialog.Content></AccessibleDialog.Portal></AccessibleDialog.Root>}
    {discardOpen && <DiscardDialog key={game.me} playerName={me.name} resources={me.resources} required={owed} receipt={discardReceipt} busy={busy} confirm={confirmDiscard} finished={finishDiscard} clock={game.settings.turnTimer} started={game.turnStartedAt}/>}
    {panel === "cards" && !discardOpen && <CardsPanel me={me} game={game} act={act} busy={busy} close={() => setPanel(null)}/>}
    {robberChoice && game.mustMoveRobber && <Panel title="Take a card from…" icon={<Shield/>} close={()=>setRobberChoice(null)}><div className="victim-options">{robberChoice.victims.map(id=>{const p=game.players.find(p=>p.id===id)!;return <button key={id} disabled={busy} onClick={async()=>{if(await act("moveRobber",{tile:robberChoice.tile,victim:id}))setRobberChoice(null);}}><span className="avatar" style={{background:p.color}}>{p.name[0]}</span><b>{p.name}</b><Layers/>{p.resourceCount}<ChevronRight/></button>;})}</div></Panel>}
    {panel === "rules" && !discardOpen && <RulesPanel game={game} close={() => setPanel(null)}/>}
    {game.status === "finished" && <div className="winner-card"><Crown/><h2>{game.players.find(p => p.id === game.winnerId)?.name} wins!</h2><button className="primary" onClick={leave}>Back to menu</button></div>}
    {(error || notice) && <div className={`table-toast ${error ? "error" : ""}`} role={error ? "alert" : "status"}>{error ? <X/> : <Check/>}<span>{error || notice}</span><button aria-label="Dismiss notification" onClick={() => { clearError(); setNotice(""); }}><X/></button></div>}
  </main>;
}

function PieceIcon({kind}: {kind: "road" | "settlement" | "city"}) {
  return <svg viewBox="0 0 40 40" fill="none" className="build-piece" aria-hidden="true">{kind === "road" ? <><path d="m7 28 23-17 5 7L12 35Z" fill="currentColor"/><path d="m7 28 23-17 5 7L12 35Z" stroke="currentColor" strokeWidth="2"/><path d="m11 28 19-14" stroke="#fff" strokeOpacity=".55" strokeWidth="2"/></> : kind === "settlement" ? <><path d="m5 19 15-13 15 13v15H5Z" fill="currentColor"/><path d="m3 20 17-15 17 15" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"/><path d="M17 34V23h7v11" fill="#fff4d7"/></> : <><path d="M4 19 15 9l11 10v15H4Z" fill="currentColor"/><path d="M23 10h12v24H23Z" fill="currentColor"/><path d="m21 10 8-8 8 8" fill="currentColor"/><path d="M12 34V24h6v10M27 16h4v5" fill="#fff4d7"/></>}</svg>;
}

function Landing({ screen, setScreen, name, setName, joinCode, setJoinCode, createRoom, joinRoom, busy, error, saved, resume }: any) {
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
    <div className="title-world" aria-hidden="true">
      <svg className="title-sea" width="100%" height="100%"><defs><pattern id="menu-waves" width="160" height="96" patternUnits="userSpaceOnUse"><path d="M12 27q12-10 24 0t24 0M95 74q12-10 24 0t24 0" fill="none" stroke="#bcdfcb" strokeOpacity=".17" strokeWidth="2.5" strokeLinecap="round"/></pattern></defs><rect width="100%" height="100%" fill="url(#menu-waves)"/></svg>
      <div className="title-island"><img src="/harbor-island-storybook-v2.png" alt="" fetchPriority="high"/><div className="island-ripple"/></div>
      <div className="title-compass"><Anchor/></div>
      <div className="title-floating-cards">{(["lumber","grain","ore"] as Resource[]).map(r=><ResourceCardFace key={r} resource={r}/>)}</div>
    </div>

    <section className="title-content" inert={screen !== "home"}>
      <header className="game-title"><span className="title-ornament">✦</span><h1>Harbor <i>&</i><br/>Hearth</h1></header>
      <nav className="title-actions" aria-label="Main menu">
        <label className="menu-name"><Users aria-hidden="true"/><input name="playerName" aria-label="Your name" placeholder="Your name" autoComplete="nickname" value={name||""} maxLength={20} disabled={busy} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!busy){e.preventDefault();void createRoom();}}}/></label>
        {saved&&<button className="menu-resume" onClick={resume}><RotateCcw/><span>Resume game<small>{saved.code}</small></span><ChevronRight/></button>}
        <button className="menu-play host" disabled={busy} onClick={()=>void createRoom()}><span className="menu-action-icon"><Anchor/></span><span>Create room</span><ChevronRight/></button>
        <button className="menu-play join" disabled={busy} onClick={() => setScreen("join")}><span className="menu-action-icon"><Users/></span><span>Join with code</span><ChevronRight/></button>
        <a className="menu-practice" href="/board-preview/"><BookOpen/><span>Practice</span><ArrowRight/></a>
      </nav>

      {screen==="home"&&error&&<p className="menu-error" role="alert">{error}</p>}
    </section>
    <div className="title-table-pieces" aria-hidden="true"><KenneyDie n={3}/><KenneyDie n={5}/><PieceIcon kind="settlement"/><PieceIcon kind="city"/></div>
    <footer className="title-footer" inert={screen!=="home"}><span>Built by <a href="https://gprabhanjana.netlify.app" target="_blank" rel="noopener noreferrer">prabhanjana</a></span></footer>
    {screen === "join" && <div className="modal-backdrop"><section ref={dialog} className="welcome-card" role="dialog" aria-modal="true" aria-labelledby="welcome-title"><form onSubmit={event=>{event.preventDefault();if(!busy)void joinRoom();}}><button type="button" className="modal-x" onClick={()=>setScreen("home")} aria-label="Close"><X/></button><h2 id="welcome-title">Join room</h2><label>Your name<input name="playerName" autoFocus value={name} maxLength={20} autoComplete="nickname" onChange={e=>setName(e.target.value)} placeholder="Name"/></label><label>Six-character code<input className="code-input" value={joinCode} maxLength={6} onChange={e=>setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,""))} placeholder="H3ARTH"/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button className="primary full" disabled={busy} type="submit">{busy?"Connecting…":"Join room"}<ArrowRight/></button></form></section></div>}
  </main>;
}

function makePreview(shape = "classic", size = "standard"): PublicState {
    const board = createBoard(size as any, "HARBOR-SHOWCASE", "balanced", shape as any), now = Date.now();
    const players = [
      { id:"maya", name:"Maya", color:"#f15b4a", joinedAt:now, lastSeen:now, connected:true, resources:{ lumber:3, brick:2, grain:3, wool:1, ore:3 }, devCards:["knight"], playedDev:false, army:1, victoryCards:0, roadsLeft:11, settlementsLeft:3, citiesLeft:3, resourceCount:12, devCardCount:1 },
      { id:"ravi", name:"Ravi", color:"#40a6d9", joinedAt:now, lastSeen:now, connected:true, resources:{lumber:3,brick:3,grain:3,wool:3,ore:3}, devCards:[], playedDev:false, army:0, victoryCards:0, roadsLeft:12, settlementsLeft:3, citiesLeft:4, resourceCount:15, devCardCount:0 },
      { id:"nora", name:"Nora", color:"#f6bd45", joinedAt:now, lastSeen:now, connected:true, resources:{lumber:3,brick:3,grain:3,wool:3,ore:3}, devCards:[], playedDev:false, army:2, victoryCards:0, roadsLeft:12, settlementsLeft:3, citiesLeft:4, resourceCount:15, devCardCount:0 },
    ];
    const spots = [board.vertices[2], board.vertices[Math.min(17,board.vertices.length-1)], board.vertices[Math.min(31,board.vertices.length-2)], board.vertices[Math.min(39,board.vertices.length-3)], board.vertices[Math.min(46,board.vertices.length-4)], board.vertices[8]];
    return { code:"LOOK42", ownerId:"maya", status:"playing", createdAt:now, updatedAt:now, players, settings:{ maxPlayers:4, mapSize:size as any, mapStyle:"balanced", mapShape:shape as any, variant:"classic", targetPoints:10, turnTimer:0, friendlyRobber:false }, board,
      buildings:[{vertex:spots[0].id,owner:"maya",kind:"city"},{vertex:spots[1].id,owner:"maya",kind:"settlement"},{vertex:spots[2].id,owner:"ravi",kind:"settlement"},{vertex:spots[3].id,owner:"ravi",kind:"settlement"},{vertex:spots[4].id,owner:"nora",kind:"city"},{vertex:spots[5].id,owner:"nora",kind:"settlement"}],
      roads:[{edge:spots[0].edges[0],owner:"maya"},{edge:spots[0].edges[1],owner:"maya"},{edge:spots[1].edges[0],owner:"maya"},{edge:spots[2].edges[0],owner:"ravi"},{edge:spots[2].edges[1],owner:"ravi"},{edge:spots[4].edges[0],owner:"nora"}],
      robberTile:board.tiles.find(t=>t.terrain==="desert")!.id, turnIndex:0, stage:"action", setupOrder:[], setupIndex:0, setupPending:"settlement", lastSetupVertex:null, dice:[3,5], mustMoveRobber:false, freeRoads:0, turnStartedAt:now,
      bank:{lumber:14,brick:15,grain:13,wool:15,ore:16}, devDeck:["knight","plenty","road_building","knight","monopoly","victory","knight","plenty"], offers:[{id:"practice-offer",from:"ravi",target:"maya",give:{...empty(),wool:1},receive:{...empty(),lumber:1},createdAt:now,rejectedBy:[]}], longestRoadOwner:null, largestArmyOwner:null, winnerId:null,
      log:[{id:"1",at:now-3000,kind:"event",text:"Maya rolled 8."},{id:"2",at:now-2000,kind:"event",text:"Maya +2 cards - Ravi +1 card - Nora +0 cards"},{id:"3",at:now-1000,kind:"chat",text:"Anyone trading wool?",playerId:"ravi"}], me:"maya", revision:1 };
}
export function BoardShowcase() {
  useAppViewport();
  const [game, setGame] = useState<PublicState>(() => makePreview());
  const [error, setError] = useState("");
  const gameRef = useRef(game);
  const reset = (shape = "classic", size = "standard") => { const next = makePreview(shape,size); gameRef.current=next; setGame(next); setError(""); };
  const act: TableAction = async (type, data = {}) => {
    try {
      const next = structuredClone(gameRef.current);
      if (type === "previewSeven") {
        if (Object.keys(next.pendingDiscards || {}).length) return false;
        next.dice = [3,4]; next.stage = "action"; resolveSeven(next as unknown as GameState);
      } else if (type !== "previewNextDiscard") applyAction(next as unknown as GameState, next.me, type, data);
      if (type === "previewNextDiscard" || type === "previewSeven" || type === "roll") next.me = next.pendingDiscards?.[next.me] ? next.me : Object.keys(next.pendingDiscards || {})[0] || next.players[next.turnIndex].id;
      if (type === "endTurn") next.me = next.players[next.turnIndex].id;
      next.players.forEach(p => { p.resourceCount=RESOURCES.reduce((n,r)=>n+p.resources[r],0); p.devCardCount=p.devCards.length+p.victoryCards; });
      next.revision++; gameRef.current=next; setGame(next); setError(""); return true;
    } catch (e) { setError(e instanceof Error ? e.message : "Move unavailable"); return false; }
  };
  return <GameTable key={game.createdAt} game={game} act={act} busy={false} error={error} clearError={() => setError("")} leave={() => { location.href="/"; }} preview resetPreview={reset}/>;
}

function Lobby({ game, act, leave, busy, error, toast, setToast }: any) {
  const owner = game.ownerId === game.me;
  const previewBoard=useMemo(()=>createBoard(game.settings.mapSize,game.code,game.settings.mapStyle||"balanced",game.settings.mapShape||"classic"),[game.settings.mapSize,game.code,game.settings.mapStyle,game.settings.mapShape]);
  const inlandSpots = foundingCapacity(previewBoard);
  const fitsInlandSetup = inlandSpots >= game.players.length * 2;
  const copy = async () => { try{await navigator.clipboard.writeText(location.href);setToast("Invite link copied");}catch{setToast("Room code: "+game.code);}setTimeout(()=>setToast(""),2200); };
  return <main className="lobby-page"><header><div className="brand"><Logo /><span>Harbor <i>&</i> Hearth</span></div><button className="quiet danger" onClick={leave}><DoorOpen /> Leave room</button></header><section className="lobby-wrap"><div className="lobby-main"><h1>Lobby</h1><p className="sub">Share the code to invite players.{owner&&" Keep this tab open: the game runs in it."}</p><button className="invite-code" onClick={copy}><span>ROOM CODE</span><b>{game.code}</b><Copy /></button><div className="seat-grid">{Array.from({ length: 8 }).map((_, i) => { const p = game.players[i]; return p ? <div className="seat occupied" key={p.id}><div className="avatar large" style={{ background: p.color }}>{p.name[0].toUpperCase()}<i className={p.connected?"online":"offline"} /></div><div><strong>{p.name}</strong><span>{p.id === game.ownerId ? "Owner" : p.connected ? "Connected" : "Disconnected"}</span></div>{p.id === game.ownerId && <Crown />}{owner && p.id !== game.me && <button type="button" className="seat-remove" aria-label={"Remove "+p.name} title={"Remove "+p.name} disabled={busy} onClick={()=>act("removePlayer",{player:p.id})}><X/></button>}</div> : <div className="seat open" key={i}><div className="empty-seat"><Users /></div><div><strong>Open seat</strong></div></div>})}</div></div><aside className="settings-card"><div className="settings-head"><Landmark /><div><p>Game settings</p>{!owner && <span>Only the owner can change these</span>}</div></div><LobbySelect label="Island size" value={game.settings.mapSize} disabled={!owner || busy} onChange={(v: string) => act("updateSettings", { mapSize: v })} options={MAP_SIZE_KEYS.map(s=>[s,`${MAP_SIZES[s].label} · ${MAP_SIZES[s].tiles} tiles · ${MAP_SIZES[s].players}p`])} /><MapShapePicker size={game.settings.mapSize} value={game.settings.mapShape||"classic"} disabled={!owner||busy} onChange={shape=>act("updateSettings",{mapShape:shape})}/><MapRecommendation size={game.settings.mapSize} players={game.players.length}/><LobbySelect label="Layout" value={game.settings.mapStyle || "balanced"} disabled={!owner || busy} onChange={(v: string) => act("updateSettings", { mapStyle: v })} options={[["balanced","Balanced numbers"],["classic","Spiral · relaxed balance"],["wild","Wild · unchecked shuffle"]]} /><LobbySelect label="Pace" value={game.settings.variant} disabled={!owner || busy} onChange={(v: string) => act("updateSettings", { variant: v })} options={[["classic","Classic"],["swift","Swift"],["generous","Generous"]]} /><LobbySelect label="Clock" value={game.settings.turnTimer} disabled={!owner || busy} onChange={(v: string) => act("updateSettings", { turnTimer: +v })} options={[["0","No turn clock"],["90","90 seconds"],["120","2 minutes"],["180","3 minutes"]]} />{owner ? <button className="primary full start-game" disabled={busy || game.players.length < 2 || !fitsInlandSetup} onClick={() => act("start")}><Anchor /> Start game <ArrowRight /></button> : <div className="waiting-owner"><span /><p>Waiting for the owner to begin</p></div>}<p className="settings-foot" role="status">{!fitsInlandSetup ? `Only ${inlandSpots} inland starting spots; your crew needs ${game.players.length*2}. Choose a larger island or another shape.` : `${previewBoard.tiles.length} land · ${previewBoard.ports.length} harbors. Free starts inland; coastal settlements unlock afterward.`}</p></aside></section>{error && <div className="toast error"><X />{error}</div>}{toast && <div className="toast success"><Check />{toast}</div>}</main>;
}
function LobbySelect({ label, value, disabled, onChange, options }: any) { return <label className="lobby-select"><span>{label}</span><select aria-label={label} value={String(value)} disabled={disabled} onChange={e => onChange(e.target.value)}>{options.map(([v,l]: string[]) => <option value={v} key={v}>{l}</option>)}</select></label>; }

function MapShapePicker({size,value,onChange,disabled=false}:{size:MapSize;value:MapShape;onChange:(shape:MapShape)=>void;disabled?:boolean}){
  const boards=useMemo(()=>MAP_SHAPE_KEYS.map(shape=>({shape,board:createBoard(size,"SHAPE-PREVIEW","balanced",shape)})),[size]);
  const colors:Record<string,string>={lumber:"#427657",grain:"#d3b24d",wool:"#91ad60",brick:"#bd7354",ore:"#9da7a1",desert:"#dcc895"};
  return <fieldset className="map-picker" disabled={disabled}><legend>Landscape</legend><div className="map-shape-grid">{boards.map(({shape,board})=>{
    const vertices=new Map(board.vertices.map(v=>[v.id,v]));
    return <button type="button" className={value===shape?"chosen":""} key={shape} aria-pressed={value===shape} aria-label={MAP_SHAPES[shape].label+". "+MAP_SHAPES[shape].description} onClick={()=>onChange(shape)}>
      <svg viewBox={`38 38 ${board.width-76} ${board.height-76}`} aria-hidden="true">{board.tiles.map(t=><polygon key={t.id} points={t.vertices.map(id=>{const v=vertices.get(id)!;return v.x+","+v.y;}).join(" ")} fill={colors[t.terrain]} stroke="#f5e3b2" strokeWidth="4"/>)}</svg>
      <span>{MAP_SHAPES[shape].label}</span>{value===shape&&<Check/>}
    </button>;
  })}</div><p>{MAP_SHAPES[value].description}</p></fieldset>;
}
function MapRecommendation({size,players}:{size:MapSize;players:number}){
 const recommended=MAP_SIZES[recommendMap(players)].players;
 const capacity=MAP_SIZES[size].players;
 return players<2||capacity===recommended?null:<p className="map-recommendation" role="status">Island might be too {capacity<recommended?"small":"large"} for {players} players.</p>;
}

function PlayerCounts({ game, player }: { game: PublicState; player: PublicState["players"][number] }) {
  return <div className="player-counts"><span className="count-chip resources-count" title="Resource cards" aria-label={player.resourceCount + " resource cards"}><i />{player.resourceCount}</span><span className="count-chip progress-count" title="Progress cards" aria-label={player.devCardCount + " progress cards"}><Sparkles />{player.devCardCount}</span><span className="count-chip score-count" title="Points" aria-label={scoreOf(game, player.id) + " points"}><Crown />{scoreOf(game, player.id)}</span></div>;
}

function KenneyDie({ n }: { n: number }) {
  const face = Math.max(1, Math.min(6, n));
  return <svg className="kenney-die" viewBox="0 0 64 64" aria-label={`Die showing ${face}`} role="img"><image href="/assets/kenney/dice-white.svg" x={-80 * (face - 1)} y="0" width="464" height="64"/></svg>;
}

function DiceTray({ dice, canRoll, busy, onRoll }: { dice: [number,number] | null; canRoll: boolean; busy: boolean; onRoll: () => void }) {
  const content = <><KenneyDie n={dice?.[0] || 2}/><KenneyDie n={dice?.[1] || 5}/><span>{dice ? <><b>{dice[0] + dice[1]}</b><small>last roll</small></> : <><b>Roll</b><small>click the dice</small></>}</span></>;
  return canRoll ? <button className="dice-tray ready" disabled={busy} onClick={onRoll} aria-label="Roll the dice">{content}</button> : <div className={`dice-tray ${dice ? "rolled" : "idle"}`} key={dice?.join("-") || "idle"}>{content}</div>;
}

function ResourceCardFace({ resource, count }: { resource: Resource; count?: number }) {
  return <div className={`resource-card ${resource}`} aria-hidden="true"><ResourceGlyph resource={resource}/><small>{resourceMeta[resource].label}</small>{count && count > 1 ? <b className="stack-count">×{count}</b> : null}</div>;
}

function HandCount({count}:{count:number}) {
  const warning = count > 7;
  const label = warning ? `A 7 means discarding ${Math.floor(count/2)} resources. Progress cards don't count.` : "Safe on a 7. Progress cards don't count.";
  return <div className={`hand-total ${warning ? "at-risk" : ""}`} tabIndex={0} title={label} aria-label={`${count} resources; safe threshold 7. ${label}`}><Layers/><b>{count}<small>/7</small></b></div>;
}

function CardFeedback({game}:{game:PublicState}) {
  const [queue,setQueue] = useState<ResourceEvent[]>([]);
  const seen = useRef({me:game.me,ids:new Set((game.resourceEvents || []).map(event=>event.id))});
  useEffect(() => {
    const events = (game.resourceEvents || []).filter(event=>event.playerId===game.me);
    if (seen.current.me !== game.me) {
      seen.current = {me:game.me,ids:new Set(events.map(event=>event.id))}; setQueue([]); return;
    }
    const fresh = events.filter(event=>!seen.current.ids.has(event.id) && event.reason!=="discard");
    seen.current.ids = new Set(events.map(event=>event.id));
    if (fresh.length) setQueue(current=>[...current,...fresh].filter(event=>Date.now()-event.at<10000).slice(-4));
  },[game.me,game.resourceEvents]);
  const current=queue[0];
  useEffect(() => {
    if (!current) return;
    const timer=setTimeout(()=>setQueue(items=>items.slice(1)),CARD_FEEDBACK_MS);
    return ()=>clearTimeout(timer);
  },[current?.id]);
  if (!current) return null;
  const reasons:Record<string,string>={roll:"Harvest",buildSettlement:"Settlement",buildRoad:"Road built",buildCity:"City built",buyDev:"Progress card",playDev:"Progress played",bankTrade:"Harbor exchange",acceptTrade:"Trade complete",moveRobber:"Raider"};
  const changes=RESOURCES.filter(r=>current.changes[r]!==0);
  const description=changes.map(r=>(current.changes[r]>0?"Gained ":"Spent ")+Math.abs(current.changes[r])+" "+resourceMeta[r].label).join(". ") + (current.progress ? ". " + (current.progress > 0 ? "Gained " : "Played ") + Math.abs(current.progress) + " progress card" : "");
  return <div className="card-feedback" style={{"--feedback-duration":CARD_FEEDBACK_MS+"ms","--card-motion-duration":CARD_MOTION_MS+"ms"} as any} key={current.id} role="status" aria-live="polite" aria-label={description}>
    <span className="card-feedback-label">{reasons[current.reason] || "Cards updated"}</span>
    <div className="card-feedback-row" aria-hidden="true">{changes.map((r,i)=><div key={r} style={{"--delay":i*CARD_STAGGER_MS+"ms"} as any} className={`card-delta ${r} ${current.changes[r]>0?"gained":"spent"}`}><ResourceGlyph resource={r}/><b>{current.changes[r]>0?"+":"−"}{Math.abs(current.changes[r])}</b></div>)}{!!current.progress && <div className={`card-delta progress-change ${current.progress>0?"gained":"spent"}`} style={{"--delay":"150ms"} as any}><Sparkles/><b>{current.progress>0?"+":"−"}{Math.abs(current.progress)}</b></div>}</div>
  </div>;
}

function DiscardDialog({playerName,resources,required,receipt,busy,confirm,finished,clock,started}:{clock:number;started:number;playerName:string;resources:Inventory;required:number;receipt:Inventory|null;busy:boolean;confirm:(cards:Inventory)=>Promise<boolean>;finished:()=>void}) {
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
    return()=>{document.removeEventListener("keydown",trap,true);if(previous?.isConnected)previous.focus();else document.querySelector<HTMLButtonElement>(".table-header button")?.focus();};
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
    <header><span className="discard-seven">{receipt?<Check/>:"7"}</span><div><small className="discard-owner">{playerName}</small><h2 id="discard-title">{receipt?"Cards returned":"Choose "+target.current+" to discard"}</h2><p id="discard-help">{receipt?"":"More than 7 resources · return half, rounded down"}</p></div>{clock>0&&!receipt&&<TurnTimer started={started} seconds={clock}/>}</header>
    <div className="discard-destination" aria-hidden="true"><Landmark/><span>Supply</span></div>
    <div className="discard-cards">{RESOURCES.map((r,i)=><div className={`discard-choice ${chosen[r]?"selected":""}`} key={r} style={{"--delay":i*CARD_STAGGER_MS+"ms"} as any}>
      <button className={`mini-resource-card ${r}`} disabled={locked || total>=target.current || chosen[r]>=resources[r]} onClick={()=>change(r,1)} aria-label={`Discard one ${resourceMeta[r].label}; ${chosen[r]} selected, ${resources[r]} held`} title={resourceMeta[r].label}><ResourceGlyph resource={r}/><small className="held-count">{receipt?original.current[r]:resources[r]}</small>{chosen[r]>0 && <span className="selected-tick"><Check/></span>}</button>
      <div className="quantity-stepper"><button disabled={locked || !chosen[r]} onClick={()=>change(r,-1)} aria-label={`Keep one ${resourceMeta[r].label}`}><Minus/></button><output aria-label={`${resourceMeta[r].label} to discard`}>{chosen[r]}</output><button disabled={locked || total>=target.current || chosen[r]>=resources[r]} onClick={()=>change(r,1)} aria-label={`Discard another ${resourceMeta[r].label}`}><Plus/></button></div>
      {receipt && chosen[r]>0 && <div className={`discard-flying-card ${r}`} aria-hidden="true"><ResourceGlyph resource={r}/><b>×{chosen[r]}</b></div>}
    </div>)}</div>
    <footer><div className="discard-progress"><span role="status" aria-live="polite">{total}<small> / {target.current}</small></span><div role="progressbar" aria-label="Discard selection" aria-valuemin={0} aria-valuemax={target.current} aria-valuenow={total}><i style={{width:(total/Math.max(1,target.current))*100+"%"}}/></div></div><button className="primary" disabled={locked || total!==target.current} onClick={submit}>{receipt?<Check/>:<Layers/>}{receipt?"Returned":sending?"Returning…":"Discard "+target.current}</button></footer>
    {failed && <p className="discard-error" role="alert">Could not confirm your selection. Check the connection before trying again.</p>}
  </section></div>;
}


function ResourceHand({ resources, onTrade }: { resources: Inventory; onTrade?: (resource: Resource) => void }) {
  const ref = useRef<HTMLDivElement>(null), [width,setWidth] = useState(600);
  useEffect(() => { if (!ref.current) return; const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width)); observer.observe(ref.current); return () => observer.disconnect(); }, []);
  const cards = handEntries(resources, false);
  const stacked = cards.length > Math.max(5, Math.floor(width/44));
  const entries = stacked ? handEntries(resources, true) : cards, count = entries.length;
  return <div ref={ref} className={`table-hand ${stacked ? "stacked" : "fanned"}`} aria-label={`${cards.length} resource cards in your hand`} style={{"--cards":count} as any}>
    {entries.map(({resource:r,key},i) => <button key={key} className="hand-card" title={`${resourceMeta[r].label}${stacked ? " ×"+resources[r] : ""} · Trade`} aria-label={`${resourceMeta[r].label}${stacked ? ", "+resources[r]+" cards" : ""}, open trade`} onClick={()=>onTrade?.(r)} style={{"--offset":i-(count-1)/2,"--depth":Math.min(3,resources[r]-1)} as any}><span className="hand-card-art">{stacked && resources[r]>1 && <span className="card-underlay"/>}<ResourceCardFace resource={r} count={stacked ? resources[r] : undefined}/></span></button>)}
    {!cards.length && <span className="empty-hand"><Layers/>Your hand is empty</span>}
  </div>;
}

function TradeOffers({ game, act, onCounter, busy }: { game: PublicState; act: TableAction; busy:boolean; onCounter:(offer:PublicState["offers"][number])=>void }) {
  const me = game.players.find(p=>p.id===game.me)!;
  const offers = game.offers.filter(o => (!o.target || o.target === game.me || o.from === game.me) && !(o.rejectedBy || []).includes(game.me));
  if (!offers.length) return null;
  return <div className="table-offers" aria-label="Trade offers">{offers.map(o => {
    const mine = o.from === game.me;
    const canAccept = !busy && !mine && (game.players[game.turnIndex].id===game.me || o.from===game.players[game.turnIndex].id) && game.stage === "action" && !game.mustMoveRobber && RESOURCES.every(r=>me.resources[r]>=o.receive[r]);
    return <article className="table-offer" key={o.id}><header><Trade/><b>{mine ? "Your offer" : game.players.find(p=>p.id===o.from)?.name}</b>{mine && <button disabled={busy} className="round-control" title="Withdraw offer" aria-label="Withdraw offer" onClick={()=>act("cancelTrade",{offer:o.id})}><X/></button>}</header><div className="offer-exchange"><ResourceBundle inventory={o.give}/><ArrowRight/><ResourceBundle inventory={o.receive}/></div>{!mine && <div className="offer-actions"><button title="Accept trade" aria-label="Accept trade" disabled={!canAccept} onClick={()=>act("acceptTrade",{offer:o.id})}><Check/></button><button title="Counteroffer" aria-label="Counteroffer" disabled={busy || game.stage!=="action" || game.mustMoveRobber || o.from!==game.players[game.turnIndex].id && game.me!==game.players[game.turnIndex].id} onClick={()=>onCounter(o)}><Trade/></button><button title="Decline trade" aria-label="Decline trade" disabled={busy} onClick={()=>act("rejectTrade",{offer:o.id})}><X/></button></div>}</article>;
  })}</div>;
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

function BoardView({ board, game, onSelect, interactive, buildMode }: { board: Board; game: PublicState; onSelect: (k:"tile"|"vertex"|"edge", id:string)=>void; interactive:boolean; buildMode: BuildMode }) {
  const vertices = new Map(board.vertices.map(v => [v.id, v])), centerX = board.width / 2, centerY = board.height / 2;
  const wantsRoad = game.stage === "setup" ? game.setupPending === "road" : buildMode === "road";
  const compact=useCompactLayout(), camera=useBoardCamera(board.width,board.height);
  const [candidate,setCandidate]=useState<{kind:"tile"|"vertex"|"edge";id:string}|null>(null);
  const [portInfo,setPortInfo]=useState<string|null>(null);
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
    if(nearest){event.preventDefault();event.stopPropagation();select(nearest.kind,nearest.id);}
  };
  const candidateLegal=!!candidate && interactive && (candidate.kind==="tile" ? choosingRaider && candidate.id!==game.robberTile : candidate.kind==="edge" ? legalRoads.has(candidate.id) : legalSettlements.has(candidate.id)||legalCities.has(candidate.id));
  const selectionLabel=candidate?.kind==="tile"?"Move raider":candidate?.kind==="edge"?"Place road":buildMode==="city"?"Upgrade city":"Place settlement";
  return <><div className="board-tools" aria-label="Board view"><button aria-label="Zoom in" title="Zoom in" disabled={camera.zoom>=4} onClick={camera.zoomIn}><Plus/></button><button aria-label="Zoom out" title="Zoom out" disabled={camera.zoom<=1} onClick={camera.zoomOut}><Minus/></button><button aria-label="Fit whole island" title="Fit whole island" onClick={camera.fit}>Fit</button></div><div className="board-scroll"><svg ref={camera.svg} {...camera.handlers} onClickCapture={touchSelect} className="board-svg" data-map-size={board.tiles.length} data-zoom={camera.zoom} viewBox={camera.viewBox} role="group" aria-label="Island board">
    <defs><filter id="tileShadow"><feDropShadow dx="0" dy="5" stdDeviation="5" floodOpacity=".22"/></filter><filter id="pieceShadow"><feDropShadow dx="0" dy="3" stdDeviation="2" floodOpacity=".35"/></filter></defs>
    <g className="tiles">{board.tiles.map(tile => {
      const pts = tile.vertices.map(v => vertices.get(v)!.x + "," + vertices.get(v)!.y).join(" "), robber = game.robberTile === tile.id, tileSelectable = choosingRaider && !robber;
      return <g key={tile.id} onClick={() => tileSelectable && select("tile", tile.id)} onKeyDown={e => { if (tileSelectable && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select("tile", tile.id); } }} className={(tileSelectable ? "selectable" : "")+(candidate?.id===tile.id?" selected-target":"")} role={tileSelectable ? "button" : undefined} tabIndex={tileSelectable ? 0 : undefined} aria-label={tileSelectable ? "Move the raider to " + tile.terrain + (tile.number ? " " + tile.number : "") + " at " + tile.q + ", " + tile.r : undefined}>
        <polygon points={pts} className={"hex " + terrainClass[tile.terrain]} filter="url(#tileShadow)"/><polygon points={pts} className="hex-rim"/>{tileSelectable && <polygon points={pts} className="raider-target"/>}
        <TerrainArt terrain={tile.terrain} x={tile.x} y={tile.y - 24} scale={.78}/>
        {tile.number && <g className={(tile.number === 6 || tile.number === 8) ? "hot-number" : "number-token"}><circle cx={tile.x} cy={tile.y + 13} r="18"/><text x={tile.x} y={tile.y + 18}>{tile.number}</text><text className="pips" x={tile.x} y={tile.y + 29}>{"•".repeat(6-Math.abs(7-tile.number))}</text></g>}
        {robber && <g className="raider" transform={"translate(" + (tile.x - 12) + " " + (tile.y - 50) + ")"}><path d="M12 0C5 0 3 8 6 13C1 19 0 32 0 38h24c0-7-1-19-6-25C21 8 19 0 12 0Z"/><circle cx="9" cy="8" r="1.5"/><circle cx="15" cy="8" r="1.5"/></g>}
      </g>;
    })}</g>
    <g className="ports">{board.ports.map(port => {
      const e = board.edges.find(x => x.id === port.edge)!, a = vertices.get(e.a)!, b = vertices.get(e.b)!, mx=(a.x+b.x)/2, my=(a.y+b.y)/2;
      const land = board.tiles.find(t => t.vertices.includes(e.a) && t.vertices.includes(e.b));
      const dx=mx-(land?.x ?? centerX), dy=my-(land?.y ?? centerY), len=Math.hypot(dx,dy)||1, hx=mx+dx/len*40, hy=my+dy/len*40;
      const accessible = game.buildings.some(building => building.owner === game.me && [e.a,e.b].includes(building.vertex));
      const portLabel = (port.kind === "any" ? "3:1 any resource" : "2:1 " + resourceMeta[port.kind].label) + (accessible ? " — your harbor" : " — build on either linked corner");
      return <g className={"harbor harbor-" + port.kind + (accessible ? " owned" : "")} key={port.edge}>
        <title>{portLabel}</title>
        <circle className="harbor-node-ring" cx={a.x} cy={a.y} r="7"/><circle className="harbor-node-ring" cx={b.x} cy={b.y} r="7"/>
        <path className="harbor-pier" d={`M${a.x} ${a.y}L${hx} ${hy}L${b.x} ${b.y}`}/>
        <g transform={"translate(" + hx + " " + hy + ")"}><g className="harbor-marker" tabIndex={0} role="button" aria-label={portLabel} onClick={()=>{setCandidate(null);setPortInfo(portLabel);}} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();setCandidate(null);setPortInfo(portLabel);}}}><rect className="harbor-hitbox" x="-24" y="-34" width="62" height="56"/><g className="harbor-boat"><path className="harbor-hull" d="M-21 5Q0 18 21 5L16 15H-16Z"/><path className="harbor-sail" d="M-2 3V-23L14 1Z"/><line className="harbor-mast" x1="-2" y1="-25" x2="-2" y2="7"/><circle className="harbor-badge" cx="18" cy="-15" r="16"/><text className="harbor-ratio" x="18" y="-18">{port.kind === "any" ? "3:1" : "2:1"}</text>{port.kind === "any" ? <text className="harbor-any" x="18" y="-7">↔</text> : <g transform="translate(18 -7) scale(.22)" className="harbor-resource"><ResourceSymbol resource={port.kind}/></g>}</g></g></g>
      </g>;
    })}</g>
    <g className="roads">{board.edges.map(e => { const a = vertices.get(e.a)!, b = vertices.get(e.b)!, road = game.roads.find(r => r.edge === e.id), p = road && game.players.find(x => x.id === road.owner), selectable = legalRoads.has(e.id); return <g key={e.id} className={(selectable ? "edge-selectable" : "")+(candidate?.id===e.id?" selected-target":"")} role={selectable ? "button" : undefined} tabIndex={selectable ? 0 : undefined} aria-label={selectable ? "Legal road position" : undefined} onClick={() => selectable && select("edge", e.id)} onKeyDown={event => { if (selectable && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); select("edge", e.id); } }}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="edge-hit"/>{selectable && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="edge-touch-hit"/>}{road && <><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="road-shadow"/><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="road-piece" style={{ stroke: p?.color }}/><line x1={a.x} y1={a.y-1.6} x2={b.x} y2={b.y-1.6} className="road-sheen"/></>}</g>})}</g>
    <g className="buildings">{board.vertices.map(v => { const b = game.buildings.find(x => x.vertex === v.id), p = b && game.players.find(x => x.id === b.owner), selectable = legalSettlements.has(v.id) || legalCities.has(v.id), label = buildMode === "city" ? "Upgrade this settlement to a city" : "Legal settlement position"; return <g key={v.id} transform={"translate(" + v.x + " " + v.y + ")"} className={(selectable ? "vertex-selectable" : "")+(candidate?.id===v.id?" selected-target":"")} role={selectable ? "button" : undefined} tabIndex={selectable ? 0 : undefined} aria-label={selectable ? label : undefined} onClick={() => selectable && select("vertex", v.id)} onKeyDown={event => { if (selectable && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); select("vertex", v.id); } }}><circle r="18" className="vertex-hit"/>{b && (b.kind === "city" ? <g className="building-piece city-piece"><rect x="-12" y="-5" width="23" height="15" rx="2" fill={p?.color}/><path d="M-15-4 0-16 15-4Z" fill={p?.color}/><rect x="5" y="-18" width="8" height="20" rx="1" fill={p?.color}/><path d="M3-18 9-25 15-18Z" fill={p?.color}/><rect className="piece-door" x="-4" y="2" width="6" height="8" rx="1"/></g> : <g className="building-piece settlement-piece"><rect x="-9" y="-3" width="18" height="13" rx="2" fill={p?.color}/><path d="M-12-2 0-13 12-2Z" fill={p?.color}/><rect className="piece-door" x="-3" y="3" width="6" height="7" rx="1"/></g>)}</g>})}</g>
  </svg></div>{candidateLegal && <div className="board-confirm" role="group" aria-label="Confirm board placement"><button className="round-control" aria-label="Cancel placement" onClick={()=>setCandidate(null)}><X/></button><button className="primary" onClick={()=>{const chosen=candidate!;setCandidate(null);onSelect(chosen.kind,chosen.id);}}><Check/><span>Confirm<small>{selectionLabel}</small></span></button></div>}{portInfo && <div className="board-port-info" role="status"><Anchor/><span>{portInfo}</span><button className="round-control" aria-label="Close harbor information" onClick={()=>setPortInfo(null)}><X/></button></div>}</>;
}

function TradePanel({ game, me, give, receive, setGive, setReceive, offerGive, offerReceive, setOfferGive, setOfferReceive, tab, setTab, counterOfferId, act, busy, close }: any) {
  const active = game.players[game.turnIndex], myTurn = active?.id === game.me;
  const {counter,canPost,reason,tradingStage}=tradeDraftState(game,offerGive,offerReceive,counterOfferId);
  const rate = harborRate(game,me.id,give);
  const canHarbor = tradingStage && myTurn && give!==receive && me.resources[give]>=rate && game.bank[receive]>0;
  const root=useRef<HTMLElement>(null);
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement;
    root.current?.querySelector<HTMLButtonElement>("header nav button")?.focus();
    return()=>{if(previous?.isConnected)previous.focus();else document.querySelector<HTMLButtonElement>(".rail-trade")?.focus();};
  },[]);
  return <section ref={root} className="trade-workbench" aria-label="Trade composer">
    <header><div className="trade-heading"><Trade/><b>{counter ? "Counteroffer" : "Trade"}</b></div><nav aria-label="Trade partner"><button disabled={busy} aria-pressed={tab==="players"} className={tab==="players"?"active":""} onClick={()=>setTab("players")}><Users/>Players</button><button disabled={busy} aria-pressed={tab==="harbor"} className={tab==="harbor"?"active":""} onClick={()=>setTab("harbor")}><Anchor/>Harbor</button></nav><button className="round-control" onClick={close} aria-label="Close trade" title="Close"><X/></button></header>
    <fieldset className="trade-grid" disabled={busy}>
      {tab === "players" ? <><TradeCardPicker title="You give" value={offerGive} set={setOfferGive} limits={me.resources} blocked={offerReceive}/><div className="trade-direction"><ArrowRight/></div><TradeCardPicker title="You get" value={offerReceive} set={setOfferReceive} blocked={offerGive}/></> :
      <><SingleCardPicker title="You give" value={give} set={setGive} counts={me.resources} rates={Object.fromEntries(RESOURCES.map(r=>[r,harborRate(game,me.id,r)])) as Record<Resource,number>} blocked={receive}/><div className="trade-direction"><ArrowRight/><b>{rate}:1</b></div><SingleCardPicker title="You get" value={receive} set={setReceive} counts={game.bank} blocked={give}/></>}
    </fieldset>
    <div className="trade-bottom"><span className="trade-validation" role="status">{tab==="players" ? reason : !tradingStage ? (game.mustMoveRobber ? "Move the raider first" : "Trade after rolling") : !myTurn ? "Available on your turn" : give===receive ? "Choose different resources" : me.resources[give]<rate ? `Need ${rate} ${resourceMeta[give as Resource].label.toLowerCase()}` : game.bank[receive]<1 ? "That resource is out of stock" : ""}</span><button className="primary trade-confirm" disabled={busy || !(tab==="players"?canPost:canHarbor)} onClick={async()=>{const ok=tab==="players"?await act("offerTrade",{give:offerGive,receive:offerReceive,target:counter?.from||null}):await act("bankTrade",{give,receive});if(ok){setOfferGive(empty());setOfferReceive(empty());close();}}}>{tab==="players"?<Send/>:<Anchor/>}{tab==="players"?(counter?"Counteroffer":"Post offer"):"Exchange"}</button></div>
  </section>;
}
function TradeCardPicker({ title, value, set, limits, blocked }: {title:string;value:Inventory;set:React.Dispatch<React.SetStateAction<Inventory>>;limits?:Inventory;blocked:Inventory}) {
  const change = (r:Resource,delta:number) => set(current=>changeTradeQuantity(current,r,delta,limits,blocked));
  return <section className="trade-card-picker" aria-label={title}><div className="picker-title">{title}<small>{limits && <><Layers/>{RESOURCES.reduce((n,r)=>n+limits[r],0)}</>}</small></div><div className="trade-card-row">{RESOURCES.map(r=>{
    const max=Math.min(95,limits?limits[r]:95), unavailable=max===0 || blocked[r]>0;
    return <div className={`trade-card-choice ${value[r]?"chosen":""} ${unavailable?"unavailable":""}`} key={r}><button className={`mini-resource-card ${r}`} disabled={unavailable || value[r]>=max} onClick={()=>change(r,1)} aria-label={`Add ${resourceMeta[r].label} to ${title.toLowerCase()}`} title={resourceMeta[r].label}><ResourceGlyph resource={r}/>{limits && <small className="held-count">{limits[r]}</small>}{value[r]>0 && <span className="selected-tick"><Check/></span>}</button><div className="quantity-stepper"><button onClick={()=>change(r,-1)} disabled={!value[r]} aria-label={`Remove ${resourceMeta[r].label} from ${title.toLowerCase()}`}><Minus/></button><output aria-label={`${resourceMeta[r].label} quantity`}>{value[r]}</output><button onClick={()=>change(r,1)} disabled={unavailable || value[r]>=max} aria-label={`Increase ${resourceMeta[r].label} in ${title.toLowerCase()}`}><Plus/></button></div></div>;
  })}</div></section>;
}
function SingleCardPicker({title,value,set,counts,rates,blocked}: {title:string;value:Resource;set:(r:Resource)=>void;counts:Inventory;rates?:Record<Resource,number>;blocked:Resource}) {
  return <section className="trade-card-picker" aria-label={title}><div className="picker-title">{title}</div><div className="trade-card-row">{RESOURCES.map(r=><div className={`trade-card-choice ${value===r?"chosen":""}`} key={r}><button className={`mini-resource-card ${r}`} onClick={()=>set(r)} disabled={r===blocked || counts[r]<(rates?.[r]||1)} aria-label={`${title} ${resourceMeta[r].label}`} aria-pressed={value===r} title={`${resourceMeta[r].label} · ${counts[r]} available`}><ResourceGlyph resource={r}/><small className="held-count">{counts[r]}</small>{value===r && <span className="selected-tick"><Check/></span>}</button><div className="rate-label">{rates ? `${rates[r]}:1` : value===r ? <Check/> : "1"}</div></div>)}</div></section>;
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
  const canBuy=canPlay && game.stage==="action";
  const available=(card:string)=>me.devCards.filter((c:string)=>c===card).length-(me.newDevCards||[]).filter((c:string)=>c===card).length;
  const names:Record<string,string>={knight:"Knight",road_building:"Road building",plenty:"Year of plenty",monopoly:"Monopoly"};
  const descriptions:Record<string,string>={knight:"Move the raider and take a card.",road_building:"Place two roads for free.",plenty:"Choose two resources from the supply.",monopoly:"Take one resource type from everyone."};
  const ready=(card:string)=>canPlay&&!me.playedDev&&available(card)>0&&(card!=="road_building"||legalRoadEdges(game,me.id).length>0);
  const play=async(card:string)=>{if(card==="plenty"||card==="monopoly"){setChosen(card);return;}if(await act("playDev",{card}))close();};
  const selectionValid=chosen&&ready(chosen)&&(chosen!=="plenty"||RESOURCES.every(r=>game.bank[r]>=[first,second].filter(x=>x===r).length));
  return <Panel title="Progress cards" icon={<Layers/>} close={close}>
    <div className="dev-purchase"><span className="dev-card-mark"><Sparkles/></span><div><b>Draw a card</b><BuildCost cost={{grain:1,wool:1,ore:1}}/></div><button className="primary" disabled={!canBuy||!game.devDeck.length||!["grain","wool","ore"].every(r=>me.resources[r]>0)} onClick={()=>act("buyDev")}><Plus/>Draw</button></div>
    {!!me.victoryCards&&<div className="private-points"><Crown/><b>{me.victoryCards} hidden victory points</b><small>Already included in your score</small></div>}
    <div className="dev-list">{me.devCards.length?([...new Set(me.devCards)] as string[]).map(card=><button key={card} disabled={!ready(card)} onClick={()=>play(card)}>{card==="knight"?<Shield/>:<Sparkles/>}<span><b>{names[card]} ×{me.devCards.filter((c:string)=>c===card).length}</b><small>{available(card)===0?"Ready next turn":me.playedDev?"One progress card per turn":descriptions[card]}</small></span><ChevronRight/></button>):<div className="empty-panel"><Layers/>No playable progress cards</div>}</div>
    {chosen&&<div className="dev-selection"><b>{names[chosen]}</b><div className="dev-resource-options">{RESOURCES.map(r=><button disabled={chosen==="plenty"&&!game.bank[r]} aria-label={resourceMeta[r].label} aria-pressed={first===r} title={resourceMeta[r].label} key={r} className={"mini-resource-card "+r} onClick={()=>setFirst(r)}><ResourceGlyph resource={r}/></button>)}</div>{chosen==="plenty"&&<div className="dev-resource-options">{RESOURCES.map(r=><button disabled={game.bank[r]<(first===r?2:1)} aria-label={"Second "+resourceMeta[r].label} aria-pressed={second===r} title={resourceMeta[r].label} key={r} className={"mini-resource-card "+r} onClick={()=>setSecond(r)}><ResourceGlyph resource={r}/></button>)}</div>}<button className="primary" disabled={!selectionValid} onClick={async()=>{if(await act("playDev",chosen==="plenty"?{card:chosen,a:first,b:second}:{card:chosen,resource:first}))close();}}>Play<ArrowRight/></button></div>}
  </Panel>;
}
function RulesPanel({ close, game }: {close: () => void; game: PublicState}) {
  const sections = [
    {id:"setup", icon:<Flag/>, title:"Starting settlements", content:<>
      <ol><li>Place a settlement on a glowing junction, then a road on one of its adjoining highlighted edges.</li><li>Everyone places once, then again in reverse order. Both free settlements must touch three land tiles: no coast or harbor starts.</li><li>Leave at least one empty junction between every pair of settlements, including your own. Your second settlement gives one resource from each neighboring productive tile.</li></ol>
      <p>After setup, coastal settlements are allowed when connected to your roads. This inland-only setup is a house rule.</p>
    </>},
    {id:"turn", icon:<RotateCcw/>, title:"Your turn & resource production", content:<>
      <ol><li>Click the dice or Roll. Every player collects from matching numbered tiles: one card per adjacent settlement, two per city.</li><li>Build and trade in any order, as often as you can pay. Click End turn when finished.</li></ol>
      <p>More dots on a number means it rolls more often. A 6 or 8 has five chances in 36; a 2 or 12 has one. The desert and the raider’s tile produce nothing.</p>
      <p>If the supply cannot pay all players for a resource, nobody receives that resource on that roll. If only one player is owed it, they receive what remains.</p>
    </>},
    {id:"build", icon:<Hammer/>, title:"Roads, settlements & cities", content:<>
      <p>Select a piece in the build bar, then select a glowing location. On phones, preview the position and tap Confirm to place it. Pinch or use + to zoom; drag to pan and Fit to see the whole island. Only legal locations are highlighted. Select the same piece again or press Escape to cancel.</p>
      <dl><dt>Road</dt><dd>Must extend your road network or touch your building. Another player’s settlement blocks extension through that junction.</dd><dt>Settlement</dt><dd>Must connect to your road and leave one empty junction before any other settlement or city.</dd><dt>City</dt><dd>Replaces one of your settlements. It produces two cards per adjacent matching tile and is worth two points total, not three.</dd></dl>
      <p>Each player has 15 roads, 5 settlements, and 4 cities. Upgrading a settlement returns that piece to your supply. The small number on a build button shows pieces remaining.</p>
    </>},
    {id:"trade", icon:<Trade/>, title:"Player offers & counteroffers", content:<>
      <ol><li>Click Trade, or a resource in your hand, and choose Players.</li><li>Click a resource card or + to add one. Use − to remove one. Choose cards under You give and You get.</li><li>Post offer. Other players can accept, decline, or counter using the buttons beside your offer.</li></ol>
      <p>Only the active player may start an offer. Others may counter an open offer from that player, even though it is not their turn. Accepting immediately exchanges the cards; posting does not reserve them.</p>
      <p>Both sides must contain cards, and the same resource cannot appear on both sides. You can only give cards you hold. A new offer replaces your previous offer; offers close at the end of the turn or when their owner can no longer pay.</p>
      <p>On another player’s offer, the arrow shows what they give → what they want from you. A counteroffer opens these amounts reversed so the editor always shows your perspective.</p>
    </>},
    {id:"harbor", icon:<Anchor/>, title:"Harbors & supply exchanges", content:<>
      <p>Choose Harbor in the trade panel to exchange with the supply immediately. No other player needs to accept. Select one resource to give and a different resource to receive.</p>
      <div className="guide-rates"><span><b>4:1</b>No harbor</span><span><b>3:1</b>Any-resource harbor</span><span><b>2:1</b>Matching resource harbor</span></div>
      <p>A settlement or city at either of the two junctions connected to a harbor’s piers unlocks its rate. A road alone does not. The best rate applies automatically; a specialist harbor only discounts the resource on its sail.</p>
      <p>Each Exchange gives one card. You must be in your action phase, hold enough matching cards, and choose a resource still in the supply.</p>
    </>},
    {id:"seven", icon:<Shield/>, title:"Seven, discarding & the raider", content:<>
      <p>Seven is a risk threshold, not a hard hand limit. You may hold more than seven cards. Only a rolled 7 makes everyone with more than seven resource cards discard half, rounded down: 8 or 9 cards means discard 4; 10 or 11 means discard 5.</p>
      <ol><li>Choose exactly the required number in the discard window. Use + and − to adjust, then confirm.</li><li>After all discards, the active player clicks a different land tile to move the raider.</li><li>If opponents there have cards, select whom to steal one random resource from. With one eligible opponent, the choice is automatic.</li></ol>
      <p>The raider blocks production on its tile. A Knight moves the raider but does not trigger discards. Progress cards never count toward your resource-card limit.</p>
      {game.settings.friendlyRobber && <p>Friendly raider is on: opponents with two or fewer visible points are protected from theft.</p>}
    </>},
    {id:"progress", icon:<Layers/>, title:"Progress cards", content:<>
      <p>Open the stacked-card button in the build bar. Draw costs one grain, one wool, and one ore. Newly drawn action cards wait until your next turn. Play at most one per turn, before or after rolling.</p>
      <dl><dt>Knight</dt><dd>Move the raider, steal if possible, and add one to your army.</dd><dt>Road building</dt><dd>Place up to two legal roads without paying. Before rolling, finish these placements first. Ending your action phase forfeits unused free roads.</dd><dt>Year of plenty</dt><dd>Choose two available supply cards. You may choose the same resource twice if two remain.</dd><dt>Monopoly</dt><dd>Choose a resource; take all of that type from the other players.</dd><dt>Victory point</dt><dd>Counts immediately and stays hidden from opponents until the game ends. Your own displayed score already includes it.</dd></dl>
    </>},
    {id:"score", icon:<Crown/>, title:"Scoring & winning", content:<>
      <p>Reach {game.settings.targetPoints} points on your own turn to win.</p>
      <dl><dt>Settlement / city</dt><dd>1 / 2 points per building.</dd><dt>Longest road</dt><dd>2 points for the longest continuous route of at least 5 roads. Branches do not all add together; opponents’ buildings break a route.</dd><dt>Largest army</dt><dd>2 points for the most played Knights, with at least 3 required.</dd><dt>Hidden victory cards</dt><dd>1 point each.</dd></dl>
      <p>An award’s current holder keeps it on a tie. Without a current holder among the leaders, tied players do not receive the award.</p>
    </>},
    {id:"controls", icon:<Users/>, title:"Controls, rooms & connection", content:<>
      <p>Hover or focus a button to read its label. Use Tab to move through controls, Enter or Space to activate highlighted board targets, and Escape to close a panel or cancel building. Discard selection must be completed.</p>
      <p>The player list shows points, resource-card count, and progress-card count. Other players’ card types stay hidden. On a narrow screen, the people button opens players, offers, and chat.</p>
      <p>Share the room code to invite friends. Ownership transfers to another connected player when the owner leaves. A playing seat is retained so it can reconnect using the same browser.</p>
      <p>While reconnecting, game actions are locked until the last move is confirmed. Retry checks the connection; it does not repeat a purchase or build.</p>
      <p>{game.settings.turnTimer ? "The turn clock is " + game.settings.turnTimer + " seconds. Expired setup placements, rolls, raider moves, and discards are completed automatically; unused actions are skipped." : "This room has no turn clock. A disconnected active player is advanced after the connection grace period."} Disconnection is detected after roughly 90 seconds. Connected players’ unfinished discards still wait unless a turn clock is enabled.</p>
    </>},
    {id:"maps", icon:<Landmark/>, title:"Map sizes & house rules", content:<>
      <p>Sizes are recommendations, not restrictions. Cove has 19 land tiles; Island 24; Province 30; Realm 37; Dominion 44; Grand 52. All layouts are connected for roads: there are no ships or bridges.</p>
      <p>Balanced separates 6/8 tiles and checks inland starts and resource distribution. Spiral uses a familiar token sequence with relaxed balance. Wild is an unchecked shuffle.</p>
      <p>Free settlements must be inland. Five–six players get larger card supplies, and seven–eight use a further custom expansion. Turns remain sequential at every player count.</p>
      <p>Swift uses an 8-point target. Generous starts each player with one of every resource, in addition to the normal second-settlement resources.</p>
    </>},
  ];
  const initial = game.mustMoveRobber ? "seven" : game.stage === "setup" ? "setup" : "turn";
  return <Panel title="Game guide" icon={<BookOpen/>} close={close} className="guide-panel">
    <div className="guide-goal"><Crown/><strong>{game.settings.targetPoints} points to win</strong><span>On your turn</span></div>
    <section className="guide-costs" aria-label="Building costs">{[
      {name:"Road",piece:<PieceIcon kind="road"/>,cost:{lumber:1,brick:1}},
      {name:"Settlement",piece:<PieceIcon kind="settlement"/>,cost:{lumber:1,brick:1,grain:1,wool:1}},
      {name:"City",piece:<PieceIcon kind="city"/>,cost:{grain:2,ore:3}},
      {name:"Progress",piece:<Layers/>,cost:{grain:1,wool:1,ore:1}},
    ].map(item=><div key={item.name}><span className="guide-piece">{item.piece}</span><b>{item.name}</b><BuildCost cost={item.cost}/></div>)}</section>
    <div className="guide-resources" aria-label="Resource symbols">{RESOURCES.map(r=><span key={r} className={r}><ResourceGlyph resource={r}/>{resourceMeta[r].label}</span>)}</div>
    <div className="guide-topics">{sections.map(section=><details key={section.id} open={section.id===initial}><summary>{section.icon}<span>{section.title}</span><ChevronRight/></summary><div className="guide-topic-body">{section.content}</div></details>)}</div>
  </Panel>;
}
function Panel({ title, icon, close, children, className = "" }: any) {
  const opener=useRef<HTMLElement|null>(typeof document!=="undefined"?document.activeElement as HTMLElement:null);
  return <AccessibleDialog.Root open onOpenChange={open=>{if(!open)close();}}><AccessibleDialog.Portal><AccessibleDialog.Overlay className="panel-backdrop"/><AccessibleDialog.Content className={"side-panel accessible-panel "+className} aria-describedby={undefined} onCloseAutoFocus={event=>{event.preventDefault();if(opener.current?.isConnected)opener.current.focus();else document.querySelector<HTMLButtonElement>(".table-header button")?.focus();}}><header>{icon}<AccessibleDialog.Title asChild><h2>{title}</h2></AccessibleDialog.Title><AccessibleDialog.Close asChild><button className="round-control" aria-label="Close panel"><X/></button></AccessibleDialog.Close></header><div className="panel-body">{children}</div></AccessibleDialog.Content></AccessibleDialog.Portal></AccessibleDialog.Root>;
}
function ResourceSelect({ value, set, label }: any) { return <label className="resource-select"><span>{label}</span><select value={value} onChange={e=>set(e.target.value)}>{RESOURCES.map(r=><option value={r} key={r}>{resourceMeta[r].label}</option>)}</select></label>; }
function InventoryEditor({ title, value, set }: any) { return <div className="inventory-editor"><b>{title}</b>{RESOURCES.map(r=><label key={r}><span style={{background:resourceMeta[r].color}}><ResourceGlyph resource={r}/></span><small>{resourceMeta[r].label}</small><input type="number" min="0" max="9" value={value[r]} onChange={e=>set({...value,[r]:Math.max(0,+e.target.value)})}/></label>)}</div>; }
function inventoryText(i:Inventory){return RESOURCES.filter(r=>i[r]).map(r=>`${i[r]} ${resourceMeta[r].label}`).join(", ")||"nothing"}
function BuildCost({ cost }: { cost:Partial<Inventory> | string }) {
  if (typeof cost === "string") return <small>{cost}</small>;
  return <small className="build-cost" aria-label={inventoryText(cost as Inventory)}>{RESOURCES.filter(r=>cost[r]).map(r=><i className={r} key={r} title={resourceMeta[r].label}><ResourceGlyph resource={r}/>{cost[r]!>1 && <b>{cost[r]}</b>}</i>)}</small>;
}
function ActionButton({ icon, label, cost, onClick, active, disabled, stock }: any) { return <button className={`build-control ${active ? "selected" : ""}`} title={label + " · " + inventoryText(cost)} aria-label={label} onClick={onClick} disabled={disabled} aria-pressed={!!active}><span className="build-icon">{icon}</span>{stock!==undefined && <span className="build-stock">{stock}</span>}<BuildCost cost={cost}/></button>; }
function TurnTimer({ started, seconds }: { started:number; seconds:number }) { const [now,setNow]=useState(Date.now()); useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t)},[]); const left=Math.max(0,seconds-Math.floor((now-started)/1000)); return <span className={left<20?"turn-timer low":"turn-timer"}><Timer/>{Math.floor(left/60)}:{String(left%60).padStart(2,"0")}</span>; }
function Die({ n }: { n:number }) { return <span className="die">{[1,2,3,4,5,6].map(i=><i key={i} className={i<=n?"show":""}/>)}</span>; }
function scoreOf(game: PublicState, id:string){return game.buildings.filter(b=>b.owner===id).reduce((n,b)=>n+(b.kind==="city"?2:1),0)+(game.longestRoadOwner===id?2:0)+(game.largestArmyOwner===id?2:0)+(game.players.find(p=>p.id===id)?.victoryCards||0)}
function Logo(){return <span className="logo-mark"><Anchor/></span>}
function MiniBoard(){ const hexes=Array.from({length:19}); return <div className="mini-board">{hexes.map((_,i)=><span key={i} className={`mh mh-${i%5}`} style={{"--i":i} as any}>{i%5===0?"♠":i%5===1?"≋":i%5===2?"●":i%5===3?"◆":"▰"}</span>)}<div className="mini-settlement">⌂</div></div>}
