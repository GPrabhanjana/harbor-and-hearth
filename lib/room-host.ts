import { cleanName, createPlayer, createRoom, heartbeat, publicState, validateSettings, type GameState } from "./game.ts";
import { applyRoomRequest, fingerprint, RoomError, trackChange } from "./room-protocol.ts";

export type Envelope = { type: string; data: unknown; requestId: string; expectedRevision: number };
/** What a seat asks the host's browser: join, make a move, or (with neither) read the table. */
export type RoomRequest = { token: string; join?: { name: string; watch?: boolean }; action?: Envelope };
export type RoomReply = { status: number; body: unknown };
export type SavedRoom = {
  state: GameState; revision: number; hostId: string; savedAt: number;
  /** Tells this game from another that happens to use the same code. */
  gameId?: string;
  /** How often the game has changed hosts. */
  term?: number;
  /** Proves to the matchmaking service that this is the same room, so a returning or new host gets its code. */
  pass?: string;
};

/** Moves every time that something is measured from, for time that should not count or a clock that differs. */
export function shiftTimes(state: GameState, ms: number) {
  state.turnStartedAt += ms;
  for (const seat of [...state.players, ...(state.spectators || [])]) { seat.lastSeen += ms; if (seat.pace) seat.pace.at += ms; }
  for (const p of state.players) if (p.offeredAt) p.offeredAt += ms;
  for (const offer of state.offers) offer.createdAt += ms;
}

/** After a gap this long the host's tab was closed or asleep, so the time does not count against anyone. */
const PAUSE_MS = 30_000;
/** Joining a game that has started needs a clear "watch" from the player. The status tells the join screen to ask. */
export const STARTED = 423;
const MAX_SPECTATORS = 20;
const TOKEN = /^\w{64}$/;

export function randomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return [...crypto.getRandomValues(new Uint8Array(6))].map(byte => alphabet[byte % alphabet.length]).join("");
}
export const newToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, "0")).join("");

/** Everything a heartbeat can change apart from when somebody was last heard from. */
const summary = (state: GameState) => JSON.stringify([state.positionSince, state.discardsSince, state.ownerId, state.log.at(-1)?.id, state.offers.length, state.turnStartedAt, state.players.map(p => p.connected)]);

/** The room itself, running in the host's browser. Requests are handled one at a time and either apply fully or not at all. */
export class RoomHost {
  room: SavedRoom;
  /** Called after every change, to save the room and tell the other players. Quiet changes only note who is still here. */
  changed: (room: SavedRoom, quiet: boolean) => void = () => {};
  awakeAt: number;

  constructor(room: SavedRoom) { this.room = room; this.awakeAt = room.savedAt; }

  static create(code: string, name: string, settings: object, token = newToken()) {
    const id = crypto.randomUUID(), state = createRoom(code, name, id, token, validateSettings(settings));
    return new RoomHost({ state, revision: 0, hostId: id, savedAt: Date.now(), gameId: crypto.randomUUID(), term: 0, pass: newToken() });
  }

  get code() { return this.room.state.code; }
  get hostToken() { return this.room.state.players.find(p => p.id === this.room.hostId)!.token; }

  handle(request: RoomRequest): RoomReply {
    try {
      const token = typeof request?.token === "string" ? request.token : "";
      this.wake();
      if (request?.join) return { status: 200, body: this.join(token, request.join.name, request.join.watch === true) };
      if (request?.action) return { status: 200, body: this.act(token, request.action) };
      return { status: 200, body: this.read(token) };
    } catch (error) {
      if (error instanceof RoomError) return { status: error.status, body: { error: error.message, ...(error.state ? { state: error.state } : {}) } };
      console.error("Room request failed", error);
      return { status: 500, body: { error: "Something went wrong in the host's game. Please try again." } };
    }
  }

  private wake() {
    const now = Date.now(), gap = now - this.awakeAt, { state, hostId } = this.room;
    this.awakeAt = now;
    if (gap > PAUSE_MS) shiftTimes(state, gap);
    // This code running means the host is here, even when a background tab is slow to check in.
    const host = state.players.find(p => p.id === hostId);
    if (host?.connected) host.lastSeen = Math.max(host.lastSeen, now - 14_000);
  }

  private commit(state: GameState, quiet = false) {
    state.updatedAt = Date.now(); state.log = state.log.slice(-200);
    this.room = { ...this.room, state, revision: this.room.revision + 1, savedAt: state.updatedAt };
    this.changed(this.room, quiet);
  }

  private seat(state: GameState, token: string) {
    const seat = state.players.find(p => p.token === token) || state.spectators?.find(s => s.token === token);
    if (!seat) throw new RoomError(state.removedTokens?.includes(token) ? "The room owner removed you from this room." : "Your saved seat is not valid for this room", 401);
    return seat;
  }

  private read(token: string) {
    const state = structuredClone(this.room.state), seat = this.seat(state, token);
    if (trackChange(state, this.room.revision, () => heartbeat(state, seat.id))) this.commit(state, summary(state) === summary(this.room.state));
    return publicState(this.room.state, seat.id, this.room.revision);
  }

  private join(token: string, rawName: unknown, watch: boolean) {
    if (!TOKEN.test(token)) throw new RoomError("Invalid entry key");
    const state = structuredClone(this.room.state), existing = state.players.find(p => p.token === token) || state.spectators?.find(s => s.token === token);
    if (existing) return { playerId: existing.id, state: publicState(state, existing.id, this.room.revision) };
    if (state.removedTokens?.includes(token)) throw new RoomError("The room owner removed you from this room.", 409);
    if (state.status !== "lobby") {
      if (!watch) throw new RoomError("This game has already started, but you can watch it.", STARTED);
      return this.watch(state, token, rawName);
    }
    if (state.players.length >= 8) throw new RoomError("This room is full");
    const id = crypto.randomUUID(), name = String(rawName || "Voyager").trim().slice(0, 20) || "Voyager";
    let color = 0; while (state.players.some(p => p.color === createPlayer("", "", "", color).color)) color++;
    state.players.push(createPlayer(id, token, name, color));
    state.log.push({ id: crypto.randomUUID(), at: Date.now(), kind: "event", text: name + " joined the table." });
    this.commit(state);
    return { playerId: id, state: publicState(this.room.state, id, this.room.revision) };
  }

  private watch(state: GameState, token: string, rawName: unknown) {
    // Someone who has gone away gives up their place before anyone new is turned down.
    const id = crypto.randomUUID(), name = cleanName(String(rawName || "")), others = [...(state.spectators || [])];
    if (others.length >= MAX_SPECTATORS) { const gone = others.findIndex(s => !s.connected); if (gone < 0) throw new RoomError("Too many people are already watching this game."); others.splice(gone, 1); }
    state.spectators = [...others, { id, token, name, lastSeen: Date.now(), connected: true }];
    state.log.push({ id: crypto.randomUUID(), at: Date.now(), kind: "event", text: name + " is watching." });
    this.commit(state);
    return { playerId: id, state: publicState(this.room.state, id, this.room.revision) };
  }

  private act(token: string, { type, data, requestId, expectedRevision }: Envelope) {
    const state = structuredClone(this.room.state), { revision } = this.room;
    // Someone who left the lobby no longer has a seat, but may still be waiting to hear that leaving worked.
    const receipt = state.processedActions?.find(a => a.id === requestId && a.token === token && a.payload === fingerprint(JSON.stringify({ type, data })));
    if (receipt) return publicState(state, receipt.actor, revision);
    const seat = this.seat(state, token);
    if (applyRoomRequest(state, seat.id, revision, type, data, requestId, expectedRevision)) {
      state.processedActions!.at(-1)!.token = token;
      this.commit(state);
    }
    return publicState(this.room.state, seat.id, this.room.revision);
  }
}
