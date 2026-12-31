import { applyAction, publicState, type GameState, type Player } from "./game.ts";
export class RoomError extends Error {
  status: number; state?: ReturnType<typeof publicState>;
  constructor(message: string, status = 400, state?: ReturnType<typeof publicState>) { super(message); this.status = status; this.state = state; }
}

/** How many requests a room remembers, so a retry is recognised instead of being applied twice. */
const RECEIPTS = 256;
/** A seat may send this many requests at once, then this many per second. Far above human play. */
const BURST = 40, PER_SECOND = 2;
/**
 * Requests that stay valid when someone else acts first, because the rules re-check everything they
 * rely on. Any other request is a turn move, and must be based on the position the player was seeing.
 */
const INDEPENDENT = new Set(["chat", "leave", "updateSettings", "start", "removePlayer", "discard", "offerTrade", "cancelTrade", "rejectTrade", "acceptTrade", "confirmTrade", "back"]);

/** Everything that decides which turn moves are open. Presence, chat, ownership and offers are left out on purpose. */
function position(s: GameState) {
  return JSON.stringify([s.status, s.stage, s.turnIndex, s.setupIndex, s.setupPending, s.mustMoveRobber, s.pendingDiscards || {}, s.freeRoads, s.robberTile, s.buildings, s.roads, s.bank, s.devDeck.length,
    s.players.map(p => [p.id, p.resources, p.devCards, p.newDevCards || [], p.victoryCards, p.playedDev, p.army])]);
}
const owesDiscards = (state: GameState) => Object.keys(state.pendingDiscards || {}).length > 0;

/** Runs a change that revision + 1 will carry, and notes which earlier views it makes out of date. */
export function trackChange<T>(state: GameState, revision: number, change: () => T): T {
  const before = position(state), discarding = owesDiscards(state);
  const result = change();
  if (position(state) !== before) state.positionSince = revision + 1;
  if (!discarding && owesDiscards(state)) state.discardsSince = revision + 1;
  return result;
}

function isStale(state: GameState, type: string, revision: number, expected: number) {
  // Beyond the receipts a repeated request would look new, so nothing that old is accepted.
  if (expected > revision || revision - expected > RECEIPTS) return true;
  if (type === "discard") return expected < (state.discardsSince ?? 0);
  return !INDEPENDENT.has(type) && expected < (state.positionSince ?? revision);
}

/** Short stand-in for a stored request. It is only compared with the same seat's own requests, so it need not be cryptographic. */
export function fingerprint(text: string) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909);
  b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
  return [a >>> 0, b >>> 0, text.length].map(n => n.toString(36)).join("-");
}

function withinPace(seat: Pick<Player, "pace">, now = Date.now()) {
  const last = seat.pace || { left: BURST, at: now };
  const left = Math.min(BURST, last.left + Math.max(0, now - last.at) / 1000 * PER_SECOND);
  if (left < 1) return false;
  seat.pace = { left: left - 1, at: now };
  return true;
}

export function applyRoomRequest(state: GameState, actor: string, revision: number, type: string, data: unknown, requestId: unknown, expectedRevision: unknown) {
  if (typeof requestId !== "string" || !/^[a-zA-Z0-9-]{12,80}$/.test(requestId)) throw new RoomError("A valid request ID is required");
  if (!Number.isSafeInteger(expectedRevision) || Number(expectedRevision)<0) throw new RoomError("A valid table revision is required");
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new RoomError("Invalid action data");
  const payload=fingerprint(JSON.stringify({type,data})), previous=state.processedActions?.find(a=>a.id===requestId);
  if(previous) {
    if(previous.actor!==actor || previous.payload!==payload) throw new RoomError("This request ID was already used for another action");
    return false;
  }
  if(isStale(state,type,revision,Number(expectedRevision))) throw new RoomError("The table changed. Review it and try your move again.",409,publicState(state,actor,revision));
  const seat=state.players.find(p=>p.id===actor)||state.spectators?.find(s=>s.id===actor);
  if(seat && !withinPace(seat)) throw new RoomError("That was a lot of actions at once. Wait a moment and try again.",429);
  try { trackChange(state,revision,()=>applyAction(state,actor,type,data as Record<string,unknown>)); }
  catch(e) {
    // The rules throw plain errors written for players. Anything else is a bug, and retrying it would not help.
    if(e instanceof Error && e.constructor===Error) throw new RoomError(e.message);
    console.error("Action failed",type,e);
    throw new RoomError("That move could not be completed.");
  }
  state.processedActions=[...(state.processedActions || []),{id:requestId,actor,payload}].slice(-RECEIPTS);
  return true;
}
