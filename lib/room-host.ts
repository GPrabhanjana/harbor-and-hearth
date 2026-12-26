import { createPlayer, createRoom, heartbeat, publicState, validateSettings, type GameState } from "./game.ts";
import { applyRoomRequest, fingerprint, RoomError, trackChange } from "./room-protocol.ts";

export type Envelope = { type: string; data: unknown; requestId: string; expectedRevision: number };
/** What a seat asks the host's browser: join, make a move, or (with neither) read the table. */
export type RoomRequest = { token: string; join?: { name: string }; action?: Envelope };
export type RoomReply = { status: number; body: unknown };
export type SavedRoom = { state: GameState; revision: number; hostId: string; savedAt: number };

/** After a gap this long the host's tab was closed or asleep, so the time does not count against anyone. */
const PAUSE_MS = 30_000;
const TOKEN = /^\w{64}$/;

export function randomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return [...crypto.getRandomValues(new Uint8Array(6))].map(byte => alphabet[byte % alphabet.length]).join("");
}
export const newToken = () => [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, "0")).join("");

/** The room itself, running in the host's browser. Requests are handled one at a time and either apply fully or not at all. */
export class RoomHost {
  room: SavedRoom;
  /** Called after every change, to save the room and tell the other players. */
  changed: (room: SavedRoom) => void = () => {};
  awakeAt: number;

  constructor(room: SavedRoom) { this.room = room; this.awakeAt = room.savedAt; }

  static create(code: string, name: string, settings: object, token = newToken()) {
    const id = crypto.randomUUID(), state = createRoom(code, name, id, token, validateSettings(settings));
    return new RoomHost({ state, revision: 0, hostId: id, savedAt: Date.now() });
  }

  get code() { return this.room.state.code; }
  get hostToken() { return this.room.state.players.find(p => p.id === this.room.hostId)!.token; }

  handle(request: RoomRequest): RoomReply {
    try {
      const token = typeof request?.token === "string" ? request.token : "";
      this.wake();
      if (request?.join) return { status: 200, body: this.join(token, request.join.name) };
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
    if (gap > PAUSE_MS) { state.turnStartedAt += gap; for (const p of state.players) p.lastSeen += gap; }
    // This code running means the host is here, even when a background tab is slow to check in.
    const host = state.players.find(p => p.id === hostId);
    if (host?.connected) host.lastSeen = Math.max(host.lastSeen, now - 14_000);
  }

  private commit(state: GameState) {
    state.updatedAt = Date.now(); state.log = state.log.slice(-200);
    this.room = { ...this.room, state, revision: this.room.revision + 1, savedAt: state.updatedAt };
    this.changed(this.room);
  }

  private seat(state: GameState, token: string) {
    const seat = state.players.find(p => p.token === token);
    if (!seat) throw new RoomError(state.removedTokens?.includes(token) ? "The room owner removed you from this room." : "Your saved seat is not valid for this room", 401);
    return seat;
  }

  private read(token: string) {
    const state = structuredClone(this.room.state), seat = this.seat(state, token);
    if (trackChange(state, this.room.revision, () => heartbeat(state, seat.id))) this.commit(state);
    return publicState(this.room.state, seat.id, this.room.revision);
  }

  private join(token: string, rawName: unknown) {
    if (!TOKEN.test(token)) throw new RoomError("Invalid entry key");
    const state = structuredClone(this.room.state), existing = state.players.find(p => p.token === token);
    if (existing) return { playerId: existing.id, state: publicState(state, existing.id, this.room.revision) };
    if (state.removedTokens?.includes(token)) throw new RoomError("The room owner removed you from this room.", 409);
    if (state.status !== "lobby") throw new RoomError("This game has already started. Resume your saved seat to reconnect.");
    if (state.players.length >= 8) throw new RoomError("This room is full");
    const id = crypto.randomUUID(), name = String(rawName || "Voyager").trim().slice(0, 20) || "Voyager";
    let color = 0; while (state.players.some(p => p.color === createPlayer("", "", "", color).color)) color++;
    state.players.push(createPlayer(id, token, name, color));
    state.log.push({ id: crypto.randomUUID(), at: Date.now(), kind: "event", text: name + " joined the table." });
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
