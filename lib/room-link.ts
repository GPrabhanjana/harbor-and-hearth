import type { DataConnection, Peer } from "peerjs";
import type { PublicState } from "./game.ts";
import type { RoomSession } from "./room-client.ts";
import { newToken, randomCode, RoomHost, type RoomReply, type RoomRequest, type SavedRoom } from "./room-host.ts";

/** Reaching the host failed. The message is written for players. */
export class LinkError extends Error {}
type Events = { changed: (revision: number) => void; closed: () => void; reachable: (open: boolean) => void };
/** One seat's way to the room, wherever the room runs. */
export interface RoomLink {
  readonly code: string; readonly hosting: boolean; events: Events;
  send(request: RoomRequest): Promise<RoomReply>;
  /** Stops using the room. A host can also end it for everyone. */
  close(endRoom?: boolean): void;
}
type PeerFactory = (id?: string) => Promise<Peer>;
/** PeerJS runs the public service that introduces two browsers. The game itself never passes through it. */
const newPeer: PeerFactory = async id => { const { Peer } = await import("peerjs"); return id ? new Peer(id) : new Peer(); };

const peerId = (code: string) => "harbor-hearth-v1-" + code;
const MAX_REQUEST = 4096, MAX_GUESTS = 40, CONNECT_MS = 15_000, REPLY_MS = 8_000, RETRY_MS = 3_000;
const silent = (): Events => ({ changed() {}, closed() {}, reachable() {} });
const errorType = (error: unknown) => (error as { type?: string } | null)?.type;
function linkError(error: unknown) {
  if (error instanceof LinkError) return error;
  if (errorType(error) === "peer-unavailable") return new LinkError("The host's game isn't open right now");
  if (errorType(error) === "browser-incompatible") return new LinkError("This browser can't connect directly to other players");
  return new LinkError("Couldn't reach the host");
}

// --- Rooms saved in the host's browser
const HOST_KEY = "harbor-host-", ROOM_LIFETIME_MS = 30 * 24 * 60 * 60_000;
export function savedRoom(code: string): SavedRoom | null {
  try { return JSON.parse(localStorage.getItem(HOST_KEY + code) || "null"); } catch { return null; }
}
function saveRoom(room: SavedRoom) {
  try { localStorage.setItem(HOST_KEY + room.state.code, JSON.stringify(room)); } catch (error) { console.warn("This game could not be saved", error); }
}
export function forgetRoom(code: string) { try { localStorage.removeItem(HOST_KEY + code); } catch { /* Storage is unavailable, so nothing was saved. */ } }
function forgetOldRooms() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(HOST_KEY)) {
      const code = key.slice(HOST_KEY.length), room = savedRoom(code);
      if (!room || Date.now() - room.savedAt > ROOM_LIFETIME_MS) { forgetRoom(code); localStorage.removeItem("harbor-session-" + code); }
    }
  } catch { /* Storage is unavailable. */ }
}
/** Two tabs running one room would overwrite each other. Returns null while another tab has it. */
async function claimRoom(code: string): Promise<(() => void) | null> {
  if (typeof navigator === "undefined" || !navigator.locks) return () => {};
  return new Promise((resolve, reject) => {
    navigator.locks.request(HOST_KEY + code, { ifAvailable: true }, lock => {
      if (!lock) return resolve(null);
      return new Promise<void>(release => resolve(release));
    }).catch(reject);
  });
}

/** Runs the room in this browser and answers the other players. */
export class HostLink implements RoomLink {
  readonly hosting = true; readonly code: string; events = silent();
  factory: PeerFactory; host: RoomHost | null = null; release: (() => void) | null = null;
  peer: Peer | null = null; guests = new Set<DataConnection>(); stopped = false;
  timer: ReturnType<typeof setTimeout> | undefined; loading: Promise<void> | null = null;

  constructor(code: string, factory = newPeer) { this.code = code; this.factory = factory; }

  /** Starts a new room, or fails with "unavailable-id" if the code is in use. */
  async create(name: string, settings: object) {
    this.release = await claimRoom(this.code);
    if (!this.release) throw Object.assign(new Error("Code in use"), { type: "unavailable-id" });
    try { await this.listen(); } catch (error) { this.close(); throw error; }
    this.run(RoomHost.create(this.code, name, settings));
    saveRoom(this.host!.room);
  }

  /** Reopens the saved room. Safe to call again until it works. */
  private load() {
    return this.loading ??= (async () => {
      const release = await claimRoom(this.code);
      if (!release) throw new LinkError("This game is open in another tab");
      const room = savedRoom(this.code);
      if (this.stopped || !room) { release(); throw new LinkError("This game is no longer saved in this browser"); }
      this.release = release; this.run(new RoomHost(room));
      this.listen().catch(() => this.retry());
    })().finally(() => { this.loading = null; });
  }

  private run(host: RoomHost) {
    this.host = host;
    host.changed = room => {
      saveRoom(room); this.events.changed(room.revision);
      this.broadcast({ changed: room.revision });
    };
  }

  async send(request: RoomRequest) {
    if (!this.host) await this.load();
    return this.host!.handle(request);
  }

  private broadcast(message: object) { const text = JSON.stringify(message); for (const guest of this.guests) if (guest.open) void guest.send(text); }

  private async listen() {
    const peer = await this.factory(peerId(this.code));
    if (this.stopped) { peer.destroy(); return; }
    this.peer = peer;
    peer.on("connection", guest => this.welcome(guest));
    peer.on("open", () => this.events.reachable(true));
    peer.on("disconnected", () => { if (this.peer === peer && !this.stopped) { this.events.reachable(false); if (this.host) this.retry(); } });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { peer.destroy(); reject(new LinkError("Couldn't reach the matchmaking service")); }, CONNECT_MS);
      peer.on("open", () => { clearTimeout(timer); resolve(); });
      peer.on("error", error => { clearTimeout(timer); reject(error); });
    });
  }

  /** Players already connected keep playing while the matchmaking service is away. */
  private retry() {
    clearTimeout(this.timer);
    if (this.stopped) return;
    this.events.reachable(false);
    this.timer = setTimeout(() => {
      if (this.stopped) return;
      if (!this.peer || this.peer.destroyed) this.listen().catch(() => this.retry());
      else if (this.peer.disconnected) { this.peer.reconnect(); this.timer = setTimeout(() => { if (this.peer?.disconnected || this.peer?.destroyed) this.retry(); }, RETRY_MS); }
    }, RETRY_MS);
  }

  private welcome(guest: DataConnection) {
    if (this.guests.size >= MAX_GUESTS) { guest.on("open", () => guest.close()); return; }
    this.guests.add(guest);
    guest.on("close", () => this.guests.delete(guest));
    guest.on("error", () => { this.guests.delete(guest); guest.close(); });
    guest.on("data", raw => {
      let message: { id?: unknown; request?: RoomRequest };
      try { if (typeof raw !== "string" || raw.length > MAX_REQUEST) throw 0; message = JSON.parse(raw); if (!message?.request) throw 0; }
      catch { this.guests.delete(guest); guest.close(); return; }
      if (this.host && !this.stopped) void guest.send(JSON.stringify({ id: message.id, ...this.host.handle(message.request) }));
    });
  }

  close(endRoom = false) {
    if (this.stopped) return;
    this.stopped = true; clearTimeout(this.timer); this.events = silent();
    if (endRoom) { this.broadcast({ closed: true }); forgetRoom(this.code); }
    this.release?.();
    // Give the last message time to leave before the connections go.
    const peer = this.peer; if (peer) setTimeout(() => peer.destroy(), endRoom ? 500 : 0);
  }
}

/** Talks to the room in another player's browser. */
export class GuestLink implements RoomLink {
  readonly hosting = false; readonly code: string; events = silent();
  factory: PeerFactory; peer: Peer | null = null; connection: DataConnection | null = null;
  connecting: Promise<DataConnection> | null = null; stopped = false; count = 0;
  waiting = new Map<number, { resolve: (reply: RoomReply) => void; reject: (error: Error) => void }>();

  constructor(code: string, factory = newPeer) { this.code = code; this.factory = factory; }

  private connect() {
    if (this.connection?.open) return Promise.resolve(this.connection);
    return this.connecting ??= this.dial().catch(error => { this.drop(); throw linkError(error); }).finally(() => { this.connecting = null; });
  }

  private async dial() {
    const peer = await this.factory();
    if (this.stopped) { peer.destroy(); throw new LinkError("Left the room"); }
    this.peer = peer;
    return new Promise<DataConnection>((resolve, reject) => {
      const timer = setTimeout(() => reject(new LinkError("Couldn't connect to the host. One of your networks may be blocking it")), CONNECT_MS);
      const fail = (error: unknown) => { clearTimeout(timer); reject(error); };
      peer.on("error", fail);
      peer.on("open", () => {
        // PeerJS reopens after a lost service connection; the link to the host is already there.
        if (this.connection) return;
        const connection = this.connection = peer.connect(peerId(this.code), { reliable: true });
        connection.on("open", () => { clearTimeout(timer); resolve(connection); });
        connection.on("data", raw => this.receive(raw));
        connection.on("error", fail);
        connection.on("close", () => { fail(new LinkError("The host's game closed")); if (this.connection === connection) this.drop(); });
      });
    });
  }

  private receive(raw: unknown) {
    let message: { id?: number; changed?: number; closed?: boolean } & Partial<RoomReply>;
    try { message = JSON.parse(String(raw)); } catch { return; }
    if (message.closed) this.events.closed();
    else if (typeof message.changed === "number") this.events.changed(message.changed);
    else if (typeof message.id === "number") this.waiting.get(message.id)?.resolve({ status: Number(message.status), body: message.body });
  }

  async send(request: RoomRequest) {
    if (this.stopped) throw new LinkError("Left the room");
    const connection = await this.connect(), id = ++this.count;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<RoomReply>((resolve, reject) => {
        this.waiting.set(id, { resolve, reject });
        // Silence means the connection is dead or the host's computer is asleep, so start afresh next time.
        timer = setTimeout(() => { reject(new LinkError("The host isn't answering")); this.drop(); }, REPLY_MS);
        void connection.send(JSON.stringify({ id, request }));
      });
    } finally { clearTimeout(timer); this.waiting.delete(id); }
  }

  private drop() {
    const { peer } = this; this.peer = null; this.connection = null; peer?.destroy();
    for (const { reject } of this.waiting.values()) reject(new LinkError("Lost the connection to the host"));
  }

  close() {
    if (this.stopped) return;
    this.stopped = true; this.events = silent();
    // Let a final "leave" go out first.
    setTimeout(() => this.drop(), 300);
  }
}

export type Entry = { session: RoomSession; state: PublicState; link: RoomLink };
export const openLink = (code: string): RoomLink => savedRoom(code) ? new HostLink(code) : new GuestLink(code);

export async function createRoom(name: string, factory = newPeer): Promise<Entry> {
  forgetOldRooms();
  for (let attempt = 1; ; attempt++) {
    const link = new HostLink(randomCode(), factory);
    try { await link.create(name, { mapSize: "standard" }); }
    catch (error) {
      if (errorType(error) === "unavailable-id" && attempt < 5) continue;
      throw errorType(error) === "browser-incompatible" ? linkError(error) : new LinkError("Couldn't open a room. Check your internet connection and try again.");
    }
    const { host } = link, token = host!.hostToken;
    return { link, session: { code: link.code, token, playerId: host!.room.hostId }, state: host!.handle({ token }).body as PublicState };
  }
}

/** Takes back a saved seat if it is still valid, otherwise asks the host for a new one. */
export async function joinRoom(code: string, name: string, token: string, seat?: RoomSession | null, link: RoomLink = openLink(code), watch = false): Promise<Entry> {
  try {
    if (seat) {
      const reply = await link.send({ token: seat.token });
      if (reply.status === 200) return { link, session: seat, state: reply.body as PublicState };
    }
    const { status, body } = await link.send({ token, join: { name, watch } }), reply = body as { error?: string; playerId: string; state: PublicState };
    if (status !== 200) throw Object.assign(new LinkError(reply.error || "Could not join the room"), { status });
    return { link, session: { code, token, playerId: reply.playerId }, state: reply.state };
  } catch (error) { link.close(); throw error; }
}
export { newToken };
