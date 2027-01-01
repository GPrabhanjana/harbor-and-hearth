import {createBoard,foundingCapacity,MAP_SIZE_KEYS,MAP_SHAPE_KEYS,resourceSupply,scaledProgressDeck} from "./maps.ts";
export {createBoard,foundingCapacity,MAP_SIZES,MAP_SHAPES,MAP_SIZE_KEYS,MAP_SHAPE_KEYS,recommendMap,resourceSupply,scaledProgressDeck,mapBalance} from "./maps.ts";
export type Resource = "lumber" | "brick" | "grain" | "wool" | "ore";
export type Terrain = Resource | "desert";
export type MapSize = "compact" | "standard" | "expanded" | "large" | "vast" | "grand";
export type MapStyle = "classic" | "balanced" | "wild";
export type MapShape = "classic" | "lagoon" | "crescent" | "twin" | "crossroads" | "frontier";
/** Points needed to win. 10 is the board game; an island can fill up before anyone gets much past 15. */
export const TARGET_POINTS = { min: 7, max: 14, standard: 10 };
/** Seconds a turn may take. Every game has a clock, so one idle player can't hold up the rest. */
export const TURN_TIMERS = [60, 90, 120, 180], DEFAULT_TURN_TIMER = 90;

export const RESOURCES: Resource[] = ["lumber", "brick", "grain", "wool", "ore"];
export const COLORS = ["#f15b4a", "#40a6d9", "#f6bd45", "#7c5ce7", "#48ad77", "#ed7d31", "#d75fa7", "#708090"];
export type Inventory = Record<Resource, number>;
export type Player = { id: string; token: string; name: string; color: string; joinedAt: number; lastSeen: number; connected: boolean; resources: Inventory; devCards: string[]; newDevCards?: string[]; playedDev: boolean; army: number; victoryCards: number; roadsLeft: number; settlementsLeft: number; citiesLeft: number; pace?: { left: number; at: number };
  /** Turns in a row that ran out without a single play, and whether this turn has seen one. */ missed?: number; played?: boolean;
  /** Set after `AWAY_AFTER` missed turns, and cleared by any play. */ away?: boolean;
  /** When this player last made an offer, for the short wait before the next. */ offeredAt?: number };
export type Vertex = { id: string; x: number; y: number; edges: string[]; tiles: string[] };
export type Edge = { id: string; a: string; b: string };
export type Tile = { id: string; q: number; r: number; x: number; y: number; terrain: Terrain; number: number | null; vertices: string[] };
export type Port = { edge: string; kind: Resource | "any" };
export type Board = { tiles: Tile[]; vertices: Vertex[]; edges: Edge[]; ports: Port[]; width: number; height: number };
export type Building = { vertex: string; owner: string; kind: "settlement" | "city" };
export type Road = { edge: string; owner: string };
export type TradeOffer = { id: string; from: string; target?: string | null; give: Inventory; receive: Inventory; createdAt: number; rejectedBy?: string[]; acceptedBy?: string[] };
/** `name` is only set for people watching, who have no seat to look it up from. */
export type LogItem = { id: string; at: number; kind: "event" | "chat"; text: string; playerId?: string; name?: string };
/** Someone who arrived after the game began. They see what any opponent sees, and can chat. */
export type Spectator = { id: string; token: string; name: string; lastSeen: number; connected: boolean; pace?: { left: number; at: number } };
export type ResourceEvent = { id: string; playerId: string; reason: string; changes: Inventory; progress?: number; at: number };
export type Settings = { maxPlayers: number; mapSize: MapSize; mapStyle: MapStyle; mapShape?: MapShape; targetPoints: number; turnTimer: number; friendlyRobber: boolean; /** Lets the free starting settlements touch the sea and harbors. Off: they go inland. */ coastalStarts?: boolean; /** Cards you may hold when a 7 is rolled. 0 follows the number of players. */ discardLimit?: number };
export type GameState = { code: string; ownerId: string; status: "lobby" | "playing" | "finished"; createdAt: number; updatedAt: number; players: Player[]; settings: Settings; board: Board | null; buildings: Building[]; roads: Road[]; robberTile: string | null; turnIndex: number; stage: "setup" | "roll" | "action" | "finished"; setupOrder: string[]; setupIndex: number; setupPending: "settlement" | "road"; lastSetupVertex: string | null; dice: [number, number] | null; /** Outlives the turn, so a roll the clock makes and ends in one step is still seen. */ lastRoll?: { count: number; dice: [number, number] }; mustMoveRobber: boolean; pendingDiscards?: Record<string, number>; resourceEvents?: ResourceEvent[]; freeRoads: number; turnStartedAt: number; bank: Inventory; devDeck: string[]; offers: TradeOffer[]; longestRoadOwner: string | null; largestArmyOwner: string | null; winnerId: string | null; processedActions?: { id: string; actor: string; payload: string; token?: string }[]; positionSince?: number; discardsSince?: number; removedTokens?: string[]; spectators?: Spectator[]; log: LogItem[] };
/** Bookkeeping for room-protocol.ts and rooms.ts that never leaves the server. */
const SERVER_ONLY = ["processedActions", "positionSince", "discardsSince", "removedTokens"] as const;
export type PublicPlayer = Omit<Player, "token" | "pace" | "missed" | "played"> & { resourceCount: number; devCardCount: number };
export type PublicState = Omit<GameState, "players" | "spectators" | typeof SERVER_ONLY[number]> & { players: PublicPlayer[]; me: string; acknowledgedActions?: string[]; revision: number; spectators?: { id: string; name: string }[]; /** The host's clock, so countdowns agree on every device. */ now?: number };

const emptyInventory = (): Inventory => ({ lumber: 0, brick: 0, grain: 0, wool: 0, ore: 0 });
const sumInventory = (i: Inventory) => RESOURCES.reduce((n, r) => n + i[r], 0);
function xmur3(str: string) { let h = 1779033703 ^ str.length; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 3432918353), h = h << 13 | h >>> 19; return () => { h = Math.imul(h ^ h >>> 16, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return (h ^= h >>> 16) >>> 0; }; }
function mulberry32(a: number) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export function shuffle<T>(items: T[], seed: string): T[] { const out = [...items], random = mulberry32(xmur3(seed)()); for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; }
function distribute<T>(items: T[], count: number): T[] { const out: T[] = []; for (let i = 0; i < count; i++) out.push(items[i % items.length]); return out; }


export function createRoom(code: string, ownerName: string, playerId: string, token: string, settings: Settings): GameState { const now = Date.now(); return { code, ownerId: playerId, status: "lobby", createdAt: now, updatedAt: now, players: [createPlayer(playerId, token, ownerName, 0, now)], settings, board: null, buildings: [], roads: [], robberTile: null, turnIndex: 0, stage: "setup", setupOrder: [], setupIndex: 0, setupPending: "settlement", lastSetupVertex: null, dice: null, mustMoveRobber: false, freeRoads: 0, turnStartedAt: now, bank: { lumber: 19, brick: 19, grain: 19, wool: 19, ore: 19 }, devDeck: shuffle([...Array(14).fill("knight"), ...Array(5).fill("victory"), ...Array(2).fill("road_building"), ...Array(2).fill("plenty"), ...Array(2).fill("monopoly")], crypto.randomUUID()), offers: [], longestRoadOwner: null, largestArmyOwner: null, winnerId: null, log: [log(`Room ${code} was raised from the sea.`)] }; }
export function createPlayer(id: string, token: string, name: string, colorIndex: number, now = Date.now()): Player { return { id, token, name: cleanName(name), color: COLORS[colorIndex % COLORS.length], joinedAt: now, lastSeen: now, connected: true, resources: emptyInventory(), devCards: [], playedDev: false, army: 0, victoryCards: 0, roadsLeft: 15, settlementsLeft: 5, citiesLeft: 4 }; }
export function cleanName(name: string) { return (name || "Voyager").replace(/[<>]/g, "").trim().slice(0, 20) || "Voyager"; }
export function publicState(state: GameState, me: string, revision: number): PublicState {
  const visible={...state};for(const key of SERVER_ONLY)delete visible[key];
  return {...visible, acknowledgedActions:(state.processedActions || []).filter(action=>action.actor===me).map(action=>action.id),
    resourceEvents:(state.resourceEvents || []).filter(event=>event.playerId===me), devDeck:state.devDeck.map(()=>"hidden"),
    players:state.players.map(({token:_token,pace:_pace,missed:_missed,played:_played,...p})=>({...p,resources:p.id===me?{...p.resources}:emptyInventory(),
      devCards:p.id===me?[...p.devCards]:[],newDevCards:p.id===me?[...(p.newDevCards || [])]:[],
      victoryCards:p.id===me || state.status==="finished"?p.victoryCards:0,
      resourceCount:sumInventory(p.resources),devCardCount:p.devCards.length+p.victoryCards})),
    spectators:(state.spectators || []).filter(s=>s.connected).map(({id,name})=>({id,name})),log:state.log.slice(-80),me,revision,now:Date.now()};
}
function log(text: string, playerId?: string, kind: "event" | "chat" = "event"): LogItem { return { id: crypto.randomUUID(), at: Date.now(), text, playerId, kind }; }
function player(state: GameState, id: string) { const p = state.players.find(x => x.id === id); if (!p) throw new Error("Player not found"); return p; }
function activePlayer(state: GameState) { return state.players[state.turnIndex]; }

/**
 * A player who lets a turn run out without a single play is away. The table plays on: their turns pass after a few seconds,
 * they collect nothing new, and sevens don't wait for them. Their pieces and cards stay, and any play brings them back.
 */
export const AWAY_AFTER = 1, AWAY_SECONDS = 10;
const everyoneAway = (state: Pick<GameState | PublicState, "players">) => state.players.every(p => p.away);
/** How long the current step may take. 0 means no clock: none was set, or everyone is away and the game waits. */
export function turnSeconds(state: GameState | PublicState): number {
  if (Object.keys(state.pendingDiscards || {}).length) return state.settings.turnTimer;
  return everyoneAway(state) ? 0 : state.players[state.turnIndex]?.away ? AWAY_SECONDS : state.settings.turnTimer;
}
function madeAPlay(state: GameState, p: Player) {
  if (p.away) {
    if (everyoneAway(state)) state.turnStartedAt = Date.now(); // The game was waiting, so its clock starts again.
    p.away = false; state.log.push(log(`${p.name} is back.`, p.id));
  }
  p.missed = 0; p.played = true;
}
function missedTurn(state: GameState, p: Player) {
  if (p.away) return;
  p.missed = (p.missed || 0) + 1;
  if (p.missed >= AWAY_AFTER) { p.away = true; state.log.push(log(`${p.name} is away. The game plays on until they are back.`, p.id)); }
}
function assertTurn(state: GameState, id: string) { if (activePlayer(state)?.id !== id) throw new Error("It is not your turn"); }
function vertex(state: GameState, id: string) { const v = state.board?.vertices.find(x => x.id === id); if (!v) throw new Error("Invalid board position"); return v; }
function edge(state: GameState, id: string) { const e = state.board?.edges.find(x => x.id === id); if (!e) throw new Error("Invalid road position"); return e; }
function buildingAt(state: GameState, v: string) { return state.buildings.find(b => b.vertex === v); }
function roadAt(state: GameState, e: string) { return state.roads.find(r => r.edge === e); }
function adjacentVertices(state: GameState, id: string) { return vertex(state, id).edges.map(eid => { const e = edge(state, eid); return e.a === id ? e.b : e.a; }); }
/** Cards of one kind the bank takes for one of its own: 4, or fewer beside a harbor. */
function bankRate(state: GameState, actor: string, resource: Resource) {
  const kinds = state.board!.ports.filter(port => [edge(state, port.edge).a, edge(state, port.edge).b].some(v => buildingAt(state, v)?.owner === actor)).map(port => port.kind);
  return kinds.includes(resource) ? 2 : kinds.includes("any") ? 3 : 4;
}
function canPay(p: Player, cost: Partial<Inventory>) { return RESOURCES.every(r => p.resources[r] >= (cost[r] || 0)); }
function pay(state: GameState, p: Player, cost: Partial<Inventory>) { if (!canPay(p, cost)) throw new Error("You do not have the required resources"); for (const r of RESOURCES) { const n = cost[r] || 0; p.resources[r] -= n; state.bank[r] += n; } }

/** More players means more rolls between your turns, so bigger tables may hold more. The owner can also set it. */
export const DISCARD_LIMITS = { min: 7, max: 14 };
export const automaticDiscardLimit = (players: number) => players <= 4 ? 7 : players <= 6 ? 9 : 11;
export const discardLimit = (state: { settings: Settings; players: unknown[] }) => state.settings.discardLimit || automaticDiscardLimit(state.players.length);

/** Offers stay up this long, so there is time to change your mind and for the active player to choose. */
export const OFFER_MS = 60_000;
/** The wait between two offers by the same player: too short to notice when correcting one, long enough to stop a flood. */
export const OFFER_WAIT_MS = 5_000;
export const openOffers = (offers: TradeOffer[], now = Date.now()) => offers.filter(offer => now - offer.createdAt < OFFER_MS);

// Hex-corner graphs are bipartite: maximum independent set = vertices - maximum matching.
// Count mutually non-adjacent starting corners, including space needed by later setup turns.
export function startGame(state: GameState, actor: string) { if (state.ownerId !== actor) throw new Error("Only the room owner can start"); if (state.status !== "lobby") throw new Error("Game already started"); if (state.players.length < 2) throw new Error("At least 2 players are required"); state.settings = validateSettings(state.settings); const board = createBoard(state.settings.mapSize, state.code, state.settings.mapStyle || "balanced", state.settings.mapShape || "classic"); if (foundingCapacity(board, [], state.settings.coastalStarts) < state.players.length * 2) throw new Error(`This island has too few ${state.settings.coastalStarts ? "" : "inland "}starting spots for your crew. Choose a larger island or another shape.`); state.board = board; const supply=resourceSupply(state.players.length); state.bank=Object.fromEntries(RESOURCES.map(r=>[r,supply])) as Inventory; state.devDeck=shuffle(scaledProgressDeck(state.players.length),crypto.randomUUID()); state.robberTile = state.board.tiles.find(t => t.terrain === "desert")!.id; const ids = state.players.map(p => p.id), first = ids.indexOf(shuffle(ids, state.code + "order")[0]), order = [...ids.slice(first), ...ids.slice(0, first)]; state.setupOrder = [...order, ...[...order].reverse()]; state.setupIndex = 0; state.setupPending = "settlement"; state.lastSetupVertex = null; state.status = "playing"; state.stage = "setup"; state.turnIndex = state.players.findIndex(p => p.id === order[0]); state.turnStartedAt = Date.now(); state.log.push(log(`${player(state, order[0]).name} begins the founding round.`)); }
function validateSettlement(state: GameState, p: Player, vertexId: string, setup: boolean) {
  const v = vertex(state,vertexId), coastal = Boolean(state.settings.coastalStarts);
  if (setup && !coastal && v.tiles.length !== 3) throw new Error("Free starting settlements must be inland, where three land tiles meet");
  if (buildingAt(state,vertexId)) throw new Error("That crossing is occupied");
  if (adjacentVertices(state,vertexId).some(x=>buildingAt(state,x))) throw new Error("Settlements need one empty crossing between them");
  if (setup) {
    const remaining = state.setupOrder.length - state.setupIndex - 1;
    if (remaining > 0 && foundingCapacity(state.board!, [...state.buildings.map(b=>b.vertex),vertexId], coastal) < remaining)
      throw new Error("Leave enough starting spots for the remaining settlements");
  } else if (!v.edges.some(e=>roadAt(state,e)?.owner===p.id)) throw new Error("Connect the settlement to your road network");
}
function placeSettlement(state: GameState, p: Player, vertexId: string, setup: boolean) { validateSettlement(state, p, vertexId, setup); if (p.settlementsLeft <= 0) throw new Error("No settlement pieces left"); if (!setup) pay(state, p, { lumber: 1, brick: 1, grain: 1, wool: 1 }); p.settlementsLeft--; state.buildings.push({ vertex: vertexId, owner: p.id, kind: "settlement" }); if (setup && state.buildings.filter(b => b.owner === p.id).length === 2) for (const tid of vertex(state, vertexId).tiles) { const t = state.board!.tiles.find(x => x.id === tid)!; if (t.terrain !== "desert" && state.bank[t.terrain] > 0) { p.resources[t.terrain]++; state.bank[t.terrain]--; } } state.log.push(log(`${p.name} built a settlement.`, p.id)); }
function canConnectRoad(state: GameState, p: Player, eid: string) { const e = edge(state, eid); return [e.a, e.b].some(v => { const building = buildingAt(state, v); if (building && building.owner !== p.id) return false; return building?.owner === p.id || vertex(state, v).edges.some(other => other !== eid && roadAt(state, other)?.owner === p.id); }); }
export function legalSettlementVertices(state: GameState | PublicState, actor: string, setup = state.stage === "setup") { const p = state.players.find(x => x.id === actor); if (!p || !state.board || p.settlementsLeft <= 0) return []; return state.board.vertices.filter(v => { try { validateSettlement(state as GameState, p as Player, v.id, setup); return true; } catch { return false; } }).map(v => v.id); }
export function legalRoadEdges(state: GameState | PublicState, actor: string, setupVertex: string | null = state.stage === "setup" ? state.lastSetupVertex : null) { const p = state.players.find(x => x.id === actor); if (!p || !state.board || p.roadsLeft <= 0) return []; return state.board.edges.filter(e => !roadAt(state as GameState, e.id) && (setupVertex ? [e.a, e.b].includes(setupVertex) : canConnectRoad(state as GameState, p as Player, e.id))).map(e => e.id); }
export function legalCityVertices(state: GameState | PublicState, actor: string) { return state.buildings.filter(b => b.owner === actor && b.kind === "settlement").map(b => b.vertex); }
function placeRoad(state: GameState, p: Player, edgeId: string, free = false, setupVertex?: string | null) { const e = edge(state, edgeId); if (roadAt(state, edgeId)) throw new Error("That route is occupied"); if (setupVertex ? ![e.a, e.b].includes(setupVertex) : !canConnectRoad(state, p, edgeId)) throw new Error("Connect the road to your network"); if (p.roadsLeft <= 0) throw new Error("No road pieces left"); if (!free) pay(state, p, { lumber: 1, brick: 1 }); p.roadsLeft--; state.roads.push({ edge: edgeId, owner: p.id }); state.log.push(log(`${p.name} built a road.`, p.id)); }
function advanceSetup(state: GameState) { state.setupIndex++; state.turnStartedAt=Date.now(); if (state.setupIndex >= state.setupOrder.length) { const first = state.setupOrder[0]; state.turnIndex = state.players.findIndex(p => p.id === first); state.stage = "roll"; state.dice = null; state.turnStartedAt = Date.now(); state.log.push(log("Founding is complete. Let the first voyage begin!")); } else { const next = state.setupOrder[state.setupIndex]; state.turnIndex = state.players.findIndex(p => p.id === next); state.setupPending = "settlement"; state.lastSetupVertex = null; } activePlayer(state).played = false; }
function production(state: GameState, total: number) {
  const gains = new Map(state.players.map(p=>[p.id,emptyInventory()]));
  for(const tile of state.board!.tiles.filter(t=>t.number===total && t.id!==state.robberTile && t.terrain!=="desert"))
    for(const vid of tile.vertices) { const b=buildingAt(state,vid); if(b && !player(state,b.owner).away)gains.get(b.owner)![tile.terrain as Resource]+=b.kind==="city"?2:1; }
  for(const r of RESOURCES) {
    const entitled=state.players.filter(p=>gains.get(p.id)![r]>0);
    const demand=entitled.reduce((sum,p)=>sum+gains.get(p.id)![r],0);
    if(demand>state.bank[r] && entitled.length>1){for(const p of entitled)gains.get(p.id)![r]=0;continue;}
    for(const p of entitled) { const take=Math.min(gains.get(p.id)![r],state.bank[r]);gains.get(p.id)![r]=take;p.resources[r]+=take;state.bank[r]-=take; }
  }
  state.log.push(log(state.players.map(p=>`${p.name} +${sumInventory(gains.get(p.id)!)} cards`).join(" · ")));
}
function rollDice(state: GameState, p: Player) { const a = 1 + Math.floor(Math.random() * 6), b = 1 + Math.floor(Math.random() * 6); state.dice = [a, b]; state.lastRoll = { count: (state.lastRoll?.count || 0) + 1, dice: [a, b] }; state.stage = "action"; state.log.push(log(`${p.name} rolled ${a + b}.`, p.id)); if (a + b === 7) { resolveSeven(state); } else production(state, a + b); }
function updateAwards(state: GameState) {
  const award=(scores:{id:string;n:number}[],minimum:number,holder:string|null)=>{
    const best=Math.max(...scores.map(s=>s.n));if(best<minimum)return null;
    const leaders=scores.filter(s=>s.n===best);
    return leaders.length===1?leaders[0].id:leaders.some(s=>s.id===holder)?holder:null;
  };
  state.longestRoadOwner=award(state.players.map(p=>({id:p.id,n:longestRoad(state,p.id)})),5,state.longestRoadOwner);
  state.largestArmyOwner=award(state.players.map(p=>({id:p.id,n:p.army})),3,state.largestArmyOwner);
  const winner=activePlayer(state);
  if(state.status==="playing" && state.stage!=="setup" && winner && score(state,winner.id)>=state.settings.targetPoints){
    state.status="finished";state.stage="finished";state.winnerId=winner.id;state.offers=[];
    state.mustMoveRobber=false;state.pendingDiscards={};state.freeRoads=0;
    state.log.push(log(`${winner.name} wins with ${score(state,winner.id)} points!`,winner.id));
  }
}
export function score(state: GameState, id: string) { return state.buildings.filter(b => b.owner === id).reduce((n, b) => n + (b.kind === "city" ? 2 : 1), 0) + player(state, id).victoryCards + (state.longestRoadOwner === id ? 2 : 0) + (state.largestArmyOwner === id ? 2 : 0); }
/** Length of a player's longest unbroken route, for display. */
export function roadLength(state: GameState | PublicState, id: string) { return longestRoad(state as GameState, id); }
function longestRoad(state: GameState, owner: string) { const owned = state.roads.filter(r => r.owner === owner); let best = 0; const walk = (vid: string, used: Set<string>): number => { const blocked = buildingAt(state, vid); best = Math.max(best, used.size); if (used.size && blocked && blocked.owner !== owner) return best; for (const eid of vertex(state, vid).edges) if (!used.has(eid) && owned.some(r => r.edge === eid)) { const e = edge(state, eid), next = e.a === vid ? e.b : e.a, n = new Set(used); n.add(eid); walk(next, n); } return best; }; for (const r of owned) { const e = edge(state, r.edge); walk(e.a, new Set()); walk(e.b, new Set()); } return best; }
function ensureAction(state: GameState, actor: string) { assertTurn(state, actor); if (state.stage !== "action") throw new Error("Roll the dice first"); if (state.mustMoveRobber) throw new Error("Move the raider first"); }

// Individual private transactions preserve feedback across polling updates.
function captureResources(state: GameState) { return state.players.map(p => ({ id:p.id, resources:{...p.resources}, progress:p.devCards.length + p.victoryCards })); }
function recordResources(state: GameState, before: ReturnType<typeof captureResources>, reason: string) {
  for (const previous of before) {
    const p = state.players.find(p => p.id === previous.id); if (!p) continue;
    const changes = emptyInventory();
    for (const r of RESOURCES) changes[r] = p.resources[r] - previous.resources[r];
    const progress = p.devCards.length + p.victoryCards - previous.progress;
    if (RESOURCES.some(r => changes[r] !== 0) || progress !== 0) (state.resourceEvents ||= []).push({ id:crypto.randomUUID(), playerId:p.id, reason, changes, progress, at:Date.now() });
  }
  state.resourceEvents = (state.resourceEvents || []).slice(-160);
}
export function resolveSeven(state: GameState) {
  state.mustMoveRobber = true;
  state.turnStartedAt = Date.now();
  const limit = discardLimit(state);
  state.pendingDiscards = Object.fromEntries(state.players.filter(p => sumInventory(p.resources) > limit).map(p => [p.id, Math.floor(sumInventory(p.resources)/2)]));
  state.offers = [];
  state.log.push(log(Object.keys(state.pendingDiscards).length ? `Seven! Discard half if holding more than ${limit} resources, then move the raider.` : "Seven! Move the raider."));
  discardDisconnected(state);
}
function discardResources(state: GameState, p: Player, input: unknown) {
  const required = state.pendingDiscards?.[p.id];
  if (!required) throw new Error("You do not need to discard");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid discard selection");
  const cards = emptyInventory(), values = input as Record<string, unknown>;
  if (Object.keys(values).some(key => !RESOURCES.includes(key as Resource))) throw new Error("Invalid discard resource");
  for (const r of RESOURCES) {
    const n = values[r] ?? 0;
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > p.resources[r]) throw new Error("Invalid discard quantity");
    cards[r] = n;
  }
  if (sumInventory(cards) !== required) throw new Error(`Choose exactly ${required} cards to discard`);
  pay(state,p,cards);
  delete state.pendingDiscards![p.id];
  state.log.push(log(`${p.name} discarded ${required} cards.`,p.id));
  if (!Object.keys(state.pendingDiscards!).length) state.turnStartedAt = Date.now();
}
function discardDisconnected(state: GameState) {
  for (const p of state.players) {
    if (p.connected && !p.away || !state.pendingDiscards?.[p.id]) continue;
    const cards = RESOURCES.flatMap(r => Array(p.resources[r]).fill(r)) as Resource[], selected = emptyInventory();
    for (let n = 0; n < state.pendingDiscards[p.id]; n++) { const index = Math.floor(Math.random()*cards.length); selected[cards.splice(index,1)[0]]++; }
    discardResources(state,p,selected);
  }
}
/** `auto` is the clock acting for someone. It must not look as if they had played. */
export function applyAction(state: GameState, actor: string, type: string, data: Record<string, any>, auto = false) {
  // Commit only a fully valid action: engine callers and preview get the same atomicity as the database.
  const next=structuredClone(state),before=captureResources(next);
  next.offers=openOffers(next.offers);
  applyActionCore(next,actor,type,data || {},auto);
  if(type!=="leave")recordResources(next,before,type);
  next.offers=next.offers.filter(o=>{
    const from=next.players.find(p=>p.id===o.from);
    return from && canPay(from,o.give) && (!o.target || next.players.some(p=>p.id===o.target));
  });
  // Saying yes lasts only while the cards are still there.
  for(const o of next.offers)if(o.acceptedBy?.length)o.acceptedBy=o.acceptedBy.filter(id=>{const p=next.players.find(p=>p.id===id);return p&&canPay(p,o.receive);});
  next.log=next.log.slice(-200);
  Object.assign(state,next);
}
function applyActionCore(state: GameState, actor: string, type: string, data: Record<string, any>, auto: boolean) {
  const watcher = state.spectators?.find(s => s.id === actor);
  if (watcher) {
    watcher.lastSeen = Date.now(); watcher.connected = true;
    if (type === "leave") state.spectators = state.spectators!.filter(s => s !== watcher);
    else if (type === "chat") { const text = String(data.text || "").trim().slice(0, 220); if (text) state.log.push({ ...log(text, actor, "chat"), name: watcher.name }); }
    else throw new Error("You are watching this game");
    return;
  }
  const p = player(state, actor); p.lastSeen = Date.now(); p.connected = true;
  if (type === "chat") { const text = String(data.text || "").trim().slice(0, 220); if (text) state.log.push(log(text, actor, "chat")); return; }
  if (type === "leave") { leaveRoom(state, actor); return; }
  if (type === "updateSettings") { if (state.status !== "lobby" || state.ownerId !== actor) throw new Error("Only the owner can change lobby settings"); state.settings = validateSettings({ ...state.settings, ...data }); return; }
  if (type === "removePlayer") { removePlayer(state, actor, String(data.player)); return; }
  if (type === "start") { startGame(state, actor); return; }
  if (state.status !== "playing") throw new Error("The game is not active");
  if (!auto) madeAPlay(state, p);
  if (type === "back") return;
  if (type === "discard") { discardResources(state,p,data.cards); return; }
  if (Object.keys(state.pendingDiscards || {}).length) throw new Error("Waiting for all players to discard");
  if (state.stage === "setup") { assertTurn(state, actor); if (type === "buildSettlement" && state.setupPending === "settlement") { placeSettlement(state, p, String(data.vertex), true); state.lastSetupVertex = String(data.vertex); state.setupPending = "road"; } else if (type === "buildRoad" && state.setupPending === "road") { placeRoad(state, p, String(data.edge), true, state.lastSetupVertex); advanceSetup(state); } else throw new Error(`Place your ${state.setupPending} next`); updateAwards(state); return; }
  if (type === "roll") { assertTurn(state, actor); if (state.stage !== "roll") throw new Error("Dice already rolled"); if(state.mustMoveRobber || state.freeRoads>0)throw new Error("Finish the progress card first"); rollDice(state, p); updateAwards(state); return; }
  if (type === "moveRobber") {
    assertTurn(state,actor); if(!state.mustMoveRobber)throw new Error("The raider does not need moving");
    const tile=state.board!.tiles.find(t=>t.id===String(data.tile));
    if(!tile || tile.id===state.robberTile)throw new Error("Choose a different tile");
    const eligible=[...new Set(state.buildings.filter(b=>tile.vertices.includes(b.vertex) && b.owner!==actor &&
      (!state.settings.friendlyRobber || score(state,b.owner)-player(state,b.owner).victoryCards>2) && sumInventory(player(state,b.owner).resources)>0).map(b=>b.owner))];
    if(data.victim && !eligible.includes(String(data.victim)))throw new Error("Choose a neighboring player with cards");
    if(eligible.length>1 && !data.victim)throw new Error("Choose which neighboring player to steal from");
    state.robberTile=tile.id;
    const victimId=data.victim?String(data.victim):eligible[0];
    if(victimId){const victim=player(state,victimId),cards=RESOURCES.flatMap(r=>Array(victim.resources[r]).fill(r)) as Resource[];
      const stolen=cards[Math.floor(Math.random()*cards.length)];victim.resources[stolen]--;p.resources[stolen]++;
      state.log.push(log(`${p.name} took a hidden card from ${victim.name}.`,p.id));}
    state.mustMoveRobber=false;updateAwards(state);return;
  }
  if (type === "buildSettlement") { ensureAction(state, actor); placeSettlement(state, p, String(data.vertex), false); }
  else if (type === "buildRoad") { const free = state.freeRoads > 0; if(free){assertTurn(state,actor);if(state.mustMoveRobber)throw new Error("Move the raider first");}else ensureAction(state,actor); placeRoad(state, p, String(data.edge), free); if (free) { state.freeRoads--; if(!legalRoadEdges(state,actor).length)state.freeRoads=0; } }
  else if (type === "buildCity") { ensureAction(state, actor); const b = buildingAt(state, String(data.vertex)); if (!b || b.owner !== actor || b.kind !== "settlement") throw new Error("Upgrade one of your settlements"); if (p.citiesLeft <= 0) throw new Error("No city pieces left"); pay(state, p, { grain: 2, ore: 3 }); b.kind = "city"; p.citiesLeft--; p.settlementsLeft++; state.log.push(log(`${p.name} raised a city.`, p.id)); }
  else if (type === "bankTrade") {
    ensureAction(state, actor);
    // Either one resource name each, or whole inventories: several sets can be exchanged for several cards at once.
    const single = (value: unknown, count: number) => RESOURCES.includes(value as Resource) ? { ...emptyInventory(), [value as Resource]: count } : null;
    const give = single(data.give, bankRate(state, actor, data.give as Resource)) || sanitizeInventory(data.give), receive = single(data.receive, 1) || sanitizeInventory(data.receive);
    const earned = RESOURCES.reduce((n, r) => n + give[r] / bankRate(state, actor, r), 0);
    if (!sumInventory(give) || RESOURCES.some(r => give[r] % bankRate(state, actor, r) || give[r] && receive[r]) || earned !== sumInventory(receive)) throw new Error("Invalid trade");
    if (!canPay(p, give) || RESOURCES.some(r => state.bank[r] < receive[r])) throw new Error("Trade is unavailable");
    for (const r of RESOURCES) { const change = receive[r] - give[r]; p.resources[r] += change; state.bank[r] -= change; }
    state.log.push(log(`${p.name} traded with the harbor.`, p.id));
  }
  // Every trade is with the active player. They may ask the whole table; anyone else may only ask them.
  else if (type === "offerTrade") {
    assertTrading(state);
    const give = sanitizeInventory(data.give), receive = sanitizeInventory(data.receive), active = activePlayer(state), target = data.target ? String(data.target) : actor === active.id ? null : active.id;
    if (actor !== active.id && target !== active.id) throw new Error(`Only ${active.name} can trade with you this turn`);
    if (target && !state.players.some(other => other.id === target && other.id !== actor)) throw new Error("Trade target not found");
    if (!sumInventory(give) || !sumInventory(receive) || !canPay(p, give) || RESOURCES.some(r => give[r] && receive[r])) throw new Error("Invalid trade offer");
    const wait = (p.offeredAt || 0) + OFFER_WAIT_MS - Date.now();
    if (wait > 0) throw new Error(`You can make another offer in ${Math.ceil(wait / 1000)} s`);
    p.offeredAt = Date.now();
    state.offers = state.offers.filter(o => o.from !== actor);
    state.offers.push({ id: crypto.randomUUID(), from: actor, target, give, receive, createdAt: Date.now(), rejectedBy: [], acceptedBy: [] });
    state.log.push(log(target ? `${p.name} offered ${player(state, target).name} a trade.` : `${p.name} proposed a trade.`, p.id));
  }
  else if (type === "cancelTrade") { const offer = state.offers.find(o => o.id === String(data.offer) && o.from === actor); if (!offer) throw new Error("That offer has closed"); state.offers = state.offers.filter(o => o !== offer); }
  // Both answers can be changed for as long as the offer is up.
  else if (type === "rejectTrade") { const offer = offerFor(state, actor, data.offer); offer.acceptedBy = (offer.acceptedBy || []).filter(id => id !== actor); offer.rejectedBy = [...new Set([...(offer.rejectedBy || []), actor])]; }
  else if (type === "acceptTrade") {
    assertTrading(state);
    const offer = offerFor(state, actor, data.offer);
    if (!canPay(p, offer.receive)) throw new Error("You do not have those cards");
    // The active player has the last word: their yes settles it, anyone else's waits for them.
    if (activePlayer(state).id === actor) { completeTrade(state, offer, p); }
    else { offer.rejectedBy = (offer.rejectedBy || []).filter(id => id !== actor); offer.acceptedBy = [...new Set([...(offer.acceptedBy || []), actor])]; }
  }
  else if (type === "confirmTrade") {
    assertTurn(state, actor); assertTrading(state);
    const offer = state.offers.find(o => o.id === String(data.offer) && o.from === actor), partner = String(data.player);
    if (!offer) throw new Error("That offer has closed");
    if (!offer.acceptedBy?.includes(partner)) throw new Error("That player is no longer accepting");
    completeTrade(state, offer, player(state, partner));
  }
  else if (type === "buyDev") { ensureAction(state, actor); if (!state.devDeck.length) throw new Error("The progress deck is empty"); pay(state, p, { grain: 1, wool: 1, ore: 1 }); const card = state.devDeck.pop()!; if (card === "victory") p.victoryCards++; else { p.devCards.push(card); (p.newDevCards ||= []).push(card); } state.log.push(log(`${p.name} bought a progress card.`, p.id)); }
  else if (type === "playDev") {
    assertTurn(state,actor);
    if(!["roll","action"].includes(state.stage) || state.mustMoveRobber || state.freeRoads>0)throw new Error("Finish the current action first");
    if(p.playedDev)throw new Error("Only one progress card per turn");
    const card=String(data.card),idx=p.devCards.indexOf(card);
    if(!["knight","road_building","plenty","monopoly"].includes(card) || idx<0)throw new Error("You do not have that card");
    if(p.devCards.filter(c=>c===card).length<=(p.newDevCards || []).filter(c=>c===card).length)throw new Error("New progress cards are ready on your next turn");
    const choices=[data.a,data.b];
    if(card==="plenty"){
      if(!choices.every(r=>RESOURCES.includes(r)))throw new Error("Choose two resources");
      if(RESOURCES.some(r=>choices.filter(x=>x===r).length>state.bank[r]))throw new Error("Those resources are not available in the supply");
    }
    if(card==="monopoly" && !RESOURCES.includes(data.resource))throw new Error("Choose a resource");
    if(card==="road_building" && !legalRoadEdges(state,actor).length)throw new Error("No legal roads available");
    p.devCards.splice(idx,1);p.playedDev=true;
    if(card==="knight"){p.army++;state.mustMoveRobber=true;}
    else if(card==="road_building")state.freeRoads=Math.min(2,p.roadsLeft);
    else if(card==="plenty")for(const r of choices as Resource[]){state.bank[r]--;p.resources[r]++;}
    else if(card==="monopoly"){const r=data.resource as Resource;for(const other of state.players)if(other.id!==actor){p.resources[r]+=other.resources[r];other.resources[r]=0;}}
    state.log.push(log(`${p.name} played ${card.replaceAll("_"," ")}.`,p.id));
  }
  else if (type === "endTurn") { ensureAction(state, actor); state.offers = []; p.playedDev = false; p.newDevCards=[]; state.freeRoads = 0; state.turnIndex = (state.turnIndex + 1) % state.players.length; activePlayer(state).played = false; state.stage = "roll"; state.dice = null; state.turnStartedAt = Date.now(); state.log.push(log(`${activePlayer(state).name}'s turn begins.`, activePlayer(state).id)); }
  else throw new Error("Unknown action"); updateAwards(state);
}
function assertTrading(state: GameState) { if (state.stage !== "action" || state.mustMoveRobber) throw new Error("Trades happen after the roll and raider move"); }
function offerFor(state: GameState, actor: string, id: unknown) {
  const offer = state.offers.find(o => o.id === String(id)), active = activePlayer(state).id;
  if (!offer) throw new Error("That offer has closed");
  if (offer.from === actor || offer.target && offer.target !== actor || actor !== active && offer.from !== active) throw new Error("Trade offer not available to you");
  return offer;
}
function completeTrade(state: GameState, offer: TradeOffer, partner: Player) {
  const from = player(state, offer.from);
  if (!canPay(from, offer.give) || !canPay(partner, offer.receive)) throw new Error("A trader no longer has those cards");
  for (const r of RESOURCES) { from.resources[r] += offer.receive[r] - offer.give[r]; partner.resources[r] += offer.give[r] - offer.receive[r]; }
  delete from.offeredAt; // The wait is for offers nobody took.
  state.offers = state.offers.filter(o => o.id !== offer.id && o.from !== partner.id && o.from !== from.id);
  state.log.push(log(`${partner.name} accepted ${from.name}'s trade.`, partner.id));
}
function sanitizeInventory(input: any): Inventory {
  if(!input || typeof input!=="object" || Array.isArray(input) || Object.keys(input).some(key=>!RESOURCES.includes(key as Resource)))throw new Error("Invalid trade offer");
  const out=emptyInventory();
  for(const r of RESOURCES){const n=input[r]??0;if(typeof n!=="number" || !Number.isSafeInteger(n) || n<0 || n>95)throw new Error("Invalid trade quantity");out[r]=n;}
  return out;
}
export function validateSettings(input: Partial<Settings>): Settings { const maxPlayers = 8, mapSize: MapSize = MAP_SIZE_KEYS.includes(input.mapSize as MapSize) ? input.mapSize as MapSize : "standard", mapStyle: MapStyle = ["classic", "balanced", "wild"].includes(String(input.mapStyle)) ? input.mapStyle as MapStyle : "balanced", mapShape: MapShape = MAP_SHAPE_KEYS.includes(input.mapShape as MapShape) ? input.mapShape as MapShape : "classic", targetPoints = Math.max(TARGET_POINTS.min, Math.min(TARGET_POINTS.max, Math.round(Number(input.targetPoints)) || TARGET_POINTS.standard)); return { maxPlayers, mapSize, mapStyle, mapShape, targetPoints, turnTimer: TURN_TIMERS.includes(Number(input.turnTimer)) ? Number(input.turnTimer) : DEFAULT_TURN_TIMER, friendlyRobber: Boolean(input.friendlyRobber), coastalStarts: Boolean(input.coastalStarts), discardLimit: Number(input.discardLimit) ? Math.max(DISCARD_LIMITS.min, Math.min(DISCARD_LIMITS.max, Math.round(Number(input.discardLimit)))) : 0 }; }
function removePlayer(state: GameState, actor: string, id: string) {
  if (state.status !== "lobby" || state.ownerId !== actor) throw new Error("Only the owner can remove players, and only before the game starts");
  const target = state.players.find(p => p.id === id);
  if (!target) throw new Error("That player has already left");
  if (id === actor) throw new Error("Use Leave room to give up your own seat");
  state.removedTokens = [...(state.removedTokens || []), target.token].slice(-32);
  state.players = state.players.filter(p => p.id !== id);
  state.log.push(log(`${target.name} was removed by the owner.`));
}
export function leaveRoom(state: GameState, id: string) { const p = state.players.find(x => x.id === id); if (!p) return; const before = captureResources(state); p.connected = false; p.lastSeen = Date.now(); discardDisconnected(state); recordResources(state,before,"discard"); if (state.status === "lobby") state.players = state.players.filter(x => x.id !== id); if (state.ownerId === id) { const successor = state.players.filter(x => x.id !== id && x.connected).sort((a, b) => a.joinedAt - b.joinedAt)[0] || state.players.find(x => x.id !== id); if (successor) { state.ownerId = successor.id; state.log.push(log(`${successor.name} is now room owner.`)); } } }
export function heartbeat(state: GameState, id: string) { const before = captureResources(state); let changed = false; const now = Date.now(), p = state.players.find(x => x.id === id); for (const s of state.spectators || []) { if (s.id === id && (!s.connected || now - s.lastSeen > 15000)) { s.lastSeen = now; s.connected = true; changed = true; } else if (s.connected && now - s.lastSeen > 90000) { s.connected = false; changed = true; } } const open = openOffers(state.offers, now); if (open.length !== state.offers.length) { state.offers = open; changed = true; } if (p && (!p.connected || now - p.lastSeen > 15000)) { p.lastSeen = now; p.connected = true; changed = true; } for (const other of state.players) if (other.connected && now - other.lastSeen > 90000) { other.connected = false; changed = true; } if (!state.players.find(x => x.id === state.ownerId)?.connected) { const successor = state.players.filter(x => x.connected).sort((a, b) => a.joinedAt - b.joinedAt)[0]; if (successor && successor.id !== state.ownerId) { state.ownerId = successor.id; state.log.push(log(`${successor.name} is now room owner.`)); changed = true; } } const pending = Object.keys(state.pendingDiscards || {}).length; discardDisconnected(state); if (Object.keys(state.pendingDiscards || {}).length !== pending) { recordResources(state,before,"discard"); changed = true; } if (advanceExpiredTurn(state, now)) changed = true; return changed; }
/** Enforce the advertised clock on the server. Disconnected seats get a grace period even on relaxed tables. */
export function advanceExpiredTurn(state: GameState, now=Date.now()):boolean {
  const presence=state.players.map(p=>({id:p.id,connected:p.connected,lastSeen:p.lastSeen}));
  try{return completeExpiredTurn(state,now);}finally{for(const old of presence){const p=state.players.find(p=>p.id===old.id);if(p){p.connected=old.connected;p.lastSeen=old.lastSeen;}}}
}
function completeExpiredTurn(state: GameState, now:number):boolean {
  if(state.status!=="playing" || !state.board)return false;
  if(everyoneAway(state))return false;
  const active=activePlayer(state),seconds=turnSeconds(state),clockExpired=seconds>0 && now-state.turnStartedAt>=seconds*1000;
  const absent=!active.connected && now-active.lastSeen>=90000 && now-state.turnStartedAt>=30000;
  if(!clockExpired&&!absent)return false;
  const pending=Object.keys(state.pendingDiscards || {});
  if(pending.length){
    if(!clockExpired)return false;
    for(const id of pending){
      const p=player(state,id),pool=RESOURCES.flatMap(r=>Array(p.resources[r]).fill(r)) as Resource[],cards=emptyInventory();
      for(let n=0;n<state.pendingDiscards![id];n++){const r=pool.splice(Math.floor(Math.random()*pool.length),1)[0];cards[r]++;}
      applyAction(state,id,"discard",{cards},true);
    }
    state.turnStartedAt=now;
    state.log.push(log("The discard clock expired; remaining selections were completed at random."));
    return true;
  }
  const actor=active.id;
  if(state.stage==="setup"){
    if(state.setupPending==="settlement"){
      // Inland first, so nobody comes back to a settlement that hardly produces.
      const spots=legalSettlementVertices(state,actor,true),vertex=spots.find(id=>state.board!.vertices.find(v=>v.id===id)!.tiles.length===3)||spots[0];if(!vertex)return false;
      applyAction(state,actor,"buildSettlement",{vertex},true);
    }
    const edge=legalRoadEdges(state,actor)[0];if(!edge)return false;
    applyAction(state,actor,"buildRoad",{edge},true);
  }else{
    state.freeRoads=0;
    const moveRaider=()=>{
      const tile=state.board!.tiles.find(t=>t.id!==state.robberTile)!;
      const victim=state.buildings.find(b=>tile.vertices.includes(b.vertex)&&b.owner!==actor&&sumInventory(player(state,b.owner).resources)>0&&(!state.settings.friendlyRobber||score(state,b.owner)-player(state,b.owner).victoryCards>2))?.owner;
      applyAction(state,actor,"moveRobber",{tile:tile.id,victim},true);
    };
    if(state.mustMoveRobber)moveRaider();
    if(state.winnerId)return true;
    if(state.stage==="roll")applyAction(state,actor,"roll",{},true);
    if(state.winnerId)return true;
    if(Object.keys(state.pendingDiscards || {}).length){state.turnStartedAt=now;return true;}
    if(state.mustMoveRobber)moveRaider();
    if(!state.winnerId)applyAction(state,actor,"endTurn",{},true);
  }
  // Automatic actions do not impersonate a reconnecting client.
  const seat=player(state,actor);seat.connected=active.connected;seat.lastSeen=active.lastSeen;
  state.log.push(log(active.away?active.name+" is away. Their turn was passed.":active.name+"'s expired turn was completed automatically."));
  // `active` is from before the clock acted: in the opening round the next turn can be the same player's.
  if(!active.played)missedTurn(state,seat);
  state.log=state.log.slice(-200);
  return true;
}
