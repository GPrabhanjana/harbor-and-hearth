import type { DataConnection, Peer } from "peerjs";
import { forgetBackup, isNewer, packBackup, sameGame, storeBackup, storedBackup, termOf, unpackBackup, versionOf, type Version } from "./room-backup.ts";
import { newToken, RoomHost, type RoomReply, type RoomRequest, type SavedRoom } from "./room-host.ts";

/** Reaching the host failed. The message is written for players. */
export class LinkError extends Error {}
export type Events = {
  changed: (revision: number) => void; closed: () => void; reachable: (open: boolean) => void;
  /** Someone else runs the room now, or (when true) this browser does. */
  moved?: (hosting: boolean) => void;
  /** Between the links themselves: the host is leaving, or found that the game went on without them. */
  goodbye?: () => void; replaced?: () => void;
};
/** One seat's way to the room, wherever the room runs. */
export interface RoomLink {
  readonly code: string; readonly hosting: boolean; events: Events;
  send(request: RoomRequest): Promise<RoomReply>;
  /** Call when the network or the screen has just come back: tests the connection now instead of waiting for it to time out. */
  check(networkChanged?: boolean): void;
  /** Stops using the room. A host can also end it for everyone. */
  close(endRoom?: boolean): void;
}
export type PeerFactory = (id?: string, token?: string) => Promise<Peer>;
/** PeerJS runs the public service that introduces two browsers. The game itself never passes through it. */
export const newPeer: PeerFactory = async (id, token) => {
  const { Peer } = await import("peerjs"), options = { config: { iceServers: ICE_SERVERS }, ...(token ? { token } : {}) };
  return id ? new Peer(id, options) : new Peer(options);
};
/**
 * These only tell a browser its own public address. There is no relay (TURN) server: the ones PeerJS lists by default
 * no longer exist. Two players whose networks both refuse direct connections cannot reach each other without one.
 */
const ICE_SERVERS = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];

export const peerId = (code: string) => "harbor-hearth-v1-" + code;
const MAX_REQUEST = 4096, MAX_BACKUP = 500_000, MAX_GUESTS = 40, CONNECT_MS = 15_000, REPLY_MS = 12_000, RETRY_MS = 3_000;
/** An answer normally takes a fraction of a second. After this long without one, a new connection is tried beside the old. */
const QUIET_MS = 3_000, CHECK_MS = 1_500;
export const silent = (): Events => ({ changed() {}, closed() {}, reachable() {} });
export const errorType = (error: unknown) => (error as { type?: string } | null)?.type;
export function linkError(error: unknown) {
  if (error instanceof LinkError) return error;
  if (errorType(error) === "peer-unavailable") return new LinkError("The host's game isn't open right now");
  if (errorType(error) === "browser-incompatible") return new LinkError("This browser can't connect directly to other players");
  return new LinkError("Couldn't reach the host");
}

/** Opens a connection to one address, for a short exchange outside the game's own link. */
export async function reachOut(factory: PeerFactory, address: string, limit: number) {
  const peer = await factory();
  return new Promise<{ peer: Peer; connection: DataConnection }>((resolve, reject) => {
    let connection: DataConnection | undefined;
    const fail = (error: unknown) => { clearTimeout(timer); peer.destroy(); reject(error); };
    const timer = setTimeout(() => fail(new LinkError("Nobody answered")), limit);
    peer.on("error", fail);
    peer.on("open", () => {
      if (connection) return;
      const next = connection = peer.connect(address, { reliable: true });
      next.on("open", () => { clearTimeout(timer); resolve({ peer, connection: next }); });
      next.on("error", fail); next.on("close", () => fail(new LinkError("Nobody answered")));
    });
  });
}

// --- Rooms saved in the host's browser
const HOST_KEY = "harbor-host-";
export const ROOM_LIFETIME_MS = 30 * 24 * 60 * 60_000;
export function savedRoom(code: string): SavedRoom | null {
  try { return JSON.parse(localStorage.getItem(HOST_KEY + code) || "null"); } catch { return null; }
}
function saveRoom(room: SavedRoom) {
  try { localStorage.setItem(HOST_KEY + room.state.code, JSON.stringify(room)); } catch (error) { console.warn("This game could not be saved", error); }
}
export function forgetRoom(code: string) { forgetBackup(code); forgetHosting(code); }
function forgetHosting(code: string) { try { localStorage.removeItem(HOST_KEY + code); } catch { /* Storage is unavailable, so nothing was saved. */ } }
export function forgetOldRooms() {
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

/** A lobby can still change its map, so the board is known by its first tile too. */
const boardKey = ({ state }: SavedRoom) => state.board && state.status + state.createdAt + JSON.stringify(state.board.tiles[0]);
/** How often a host nobody talks to checks whether the game went on elsewhere, and how long it waits for an answer. */
const LOOK_MS = 15_000, LOOK_LIMIT_MS = 5_000;

/** Runs the room in this browser and answers the other players. */
export class HostLink implements RoomLink {
  readonly hosting = true; readonly code: string; events = silent();
  factory: PeerFactory; host: RoomHost | null = null; release: (() => void) | null = null;
  peer: Peer | null = null; guests = new Set<DataConnection>(); stopped = false;
  /** Players this browser has heard from, and which board they were last sent. */
  seats = new Map<DataConnection, { id: string; heardAt: number; board: unknown }>();
  /** Where this player gathered the others before taking over. Some may still be connected through it. */
  door: Peer | null = null;
  /** Lets a host who looks for another one recognise itself. */
  readonly instance = newToken(); pass = newToken();
  timer: ReturnType<typeof setTimeout> | undefined; loading: Promise<void> | null = null;
  tries = 0; looking = false; lookAt = 0; lookEvery = LOOK_MS; watch: ReturnType<typeof setInterval> | undefined;

  constructor(code: string, factory = newPeer) { this.code = code; this.factory = factory; }

  /** Starts a new room, or fails with "unavailable-id" if the code is in use. */
  async create(name: string, settings: object) {
    this.release = await claimRoom(this.code);
    if (!this.release) throw Object.assign(new Error("Code in use"), { type: "unavailable-id" });
    try { await this.listen(CONNECT_MS); } catch (error) { this.close(); throw error; }
    const host = RoomHost.create(this.code, name, settings);
    host.room.pass = this.pass; this.run(host); saveRoom(host.room);
  }

  /** Carries on another host's game. The players already gathered keep the connection they have. */
  async takeOver(room: SavedRoom, door: Peer, players: DataConnection[]) {
    const release = await claimRoom(this.code);
    if (!release || this.stopped) { release?.(); return false; }
    this.release = release; this.door = door; this.run(new RoomHost(room)); saveRoom(room); forgetBackup(this.code);
    for (const player of players) { this.welcome(player); void player.send(JSON.stringify({ leading: true })); }
    this.listen().catch(() => this.retry());
    return true;
  }

  /** Leaves the game to the others. They choose who carries on, starting with the first in line. */
  handOver() {
    const { host } = this;
    if (!host || this.stopped || !this.linked().length) return false;
    // This screen would otherwise ask for the news and so count as back at the table.
    const { events } = this; this.events = silent();
    const { state, hostId, revision } = host.room, me = state.players.find(p => p.id === hostId);
    if (!me || host.handle({ token: me.token, action: { type: "leave", data: {}, requestId: crypto.randomUUID(), expectedRevision: revision } }).status !== 200) { this.events = events; return false; }
    this.broadcast({ goodbye: true }); forgetHosting(this.code); this.close(false, 500);
    return true;
  }

  /** Reopens the saved room. Safe to call again until it works. */
  private load() {
    return this.loading ??= (async () => {
      const release = await claimRoom(this.code);
      if (!release) throw new LinkError("This game is open in another tab");
      const room = savedRoom(this.code);
      if (this.stopped || !room) { release(); throw new LinkError("This game is no longer saved in this browser"); }
      this.release = release;
      // The others may have carried on while this host was away.
      if (room.state.players.length > 1 && await this.elsewhere()) { this.replaced(room); throw new LinkError("Someone else is hosting now"); }
      if (this.stopped) throw new LinkError("Left the room");
      this.run(new RoomHost(room));
      this.listen().catch(() => this.retry());
    })().finally(() => { this.loading = null; });
  }

  private run(host: RoomHost) {
    this.host = host; host.room.pass ??= this.pass; this.pass = host.room.pass;
    host.changed = (room, quiet) => {
      saveRoom(room); this.events.changed(room.revision);
      // The copy goes first, so nobody ever sees a move that would be lost with the host.
      if (!quiet) for (const guest of this.seats.keys()) this.sendBackup(guest);
      this.broadcast({ changed: room.revision });
    };
    this.watch ??= setInterval(() => void this.lookAround(), 5_000);
  }

  private sendBackup(guest: DataConnection) {
    const seat = this.seats.get(guest), { room } = this.host!;
    if (!seat || !guest.open) return;
    void guest.send(JSON.stringify(packBackup(room, seat.board !== boardKey(room)))); seat.board = boardKey(room);
  }

  // --- Has the game moved on without this host?
  private linked() {
    const heard = new Set<string>();
    for (const [guest, seat] of this.seats) if (guest.open && Date.now() - seat.heardAt < 20_000) heard.add(seat.id);
    return this.host!.room.state.players.filter(p => p.id !== this.host!.room.hostId && heard.has(p.id));
  }
  /** Half the players or more are out of reach, so they may be playing with a new host. */
  private isolated() {
    if (!this.host || this.host.room.state.players.length < 2) return false;
    const linked = this.linked(), missing = this.host.room.state.players.filter(p => p.connected && p.id !== this.host!.room.hostId && !linked.includes(p));
    return !linked.length || missing.length >= linked.length + 1;
  }
  /** Calls the room's own address. True if a different host answers. */
  private async elsewhere() {
    const call = await reachOut(this.factory, peerId(this.code), LOOK_LIMIT_MS).catch(() => null);
    if (!call) return false;
    const answer = await new Promise<string>(resolve => {
      const timer = setTimeout(() => resolve(""), LOOK_LIMIT_MS);
      call.connection.on("data", raw => { try { const { host } = JSON.parse(String(raw)); if (typeof host === "string") { clearTimeout(timer); resolve(host); } } catch { /* Not an answer. */ } });
      call.connection.on("close", () => { clearTimeout(timer); resolve(""); });
      void call.connection.send(JSON.stringify({ who: true }));
    });
    call.peer.destroy();
    return answer !== "" && answer !== this.instance;
  }
  private replaced(room: SavedRoom) {
    const { events } = this;
    storeBackup(room); forgetHosting(this.code); this.close(); events.replaced?.();
  }
  private async lookAround() {
    if (this.stopped || this.looking) return;
    if (!this.isolated()) { this.lookEvery = LOOK_MS; return; }
    if (Date.now() - this.lookAt < this.lookEvery) return;
    this.looking = true;
    try { if (await this.elsewhere() && !this.stopped && this.isolated()) this.replaced(this.host!.room); }
    finally { this.looking = false; this.lookAt = Date.now(); this.lookEvery = Math.min(60_000, this.lookEvery * 2); }
  }

  async send(request: RoomRequest) {
    if (this.stopped) throw new LinkError("Left the room");
    if (!this.host) await this.load();
    return this.host!.handle(request);
  }

  private broadcast(message: object) { const text = JSON.stringify(message); for (const guest of this.guests) if (guest.open) void guest.send(text); }

  /**
   * The service does not confirm a code that is still registered with the same pass, but closing that attempt
   * frees it. So the first waits are short, and the next attempt gets through.
   */
  private async listen(limit = [4_000, 8_000][this.tries++] ?? CONNECT_MS) {
    const peer = await this.factory(peerId(this.code), this.pass);
    if (this.stopped) { peer.destroy(); return; }
    this.peer = peer;
    peer.on("connection", guest => this.welcome(guest));
    peer.on("open", () => { this.tries = 0; this.events.reachable(true); });
    peer.on("disconnected", () => { if (this.peer === peer && !this.stopped) { this.events.reachable(false); if (this.host) this.retry(); } });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { peer.destroy(); reject(new LinkError("Couldn't reach the matchmaking service")); }, limit);
      peer.on("open", () => { clearTimeout(timer); resolve(); });
      peer.on("error", error => { clearTimeout(timer); reject(error); });
    });
  }

  /** Players already connected keep playing while the matchmaking service is away. */
  private retry(wait = this.tries > 0 && this.tries < 3 ? 300 : RETRY_MS) {
    clearTimeout(this.timer);
    if (this.stopped) return;
    this.events.reachable(false);
    this.timer = setTimeout(() => void this.rejoin(), wait);
  }
  private async rejoin() {
    clearTimeout(this.timer);
    if (this.stopped || this.looking) return;
    // Taking the code back from a new host would split the game in two.
    if (this.isolated()) {
      this.looking = true;
      const moved = await this.elsewhere().finally(() => { this.looking = false; });
      if (this.stopped) return;
      if (moved && this.isolated()) { this.replaced(this.host!.room); return; }
      clearTimeout(this.timer);
    }
    if (!this.peer || this.peer.destroyed) this.listen().catch(() => this.retry());
    else if (this.peer.disconnected) { this.peer.reconnect(); this.timer = setTimeout(() => { if (this.stopped || this.peer?.open) return; if (this.peer && !this.peer.disconnected) this.peer.disconnect(); else this.retry(); }, RETRY_MS); }
  }

  /** Players can only find their way back while the matchmaking service can reach the host. After a network change its old line may be dead without saying so. */
  check(networkChanged = false) {
    if (this.stopped || !this.host || !this.peer) return;
    if (networkChanged && !this.peer.destroyed && this.peer.open) this.peer.disconnect();
    if (this.peer.destroyed || this.peer.disconnected) void this.rejoin();
  }

  welcome(guest: DataConnection) {
    if (this.guests.size >= MAX_GUESTS) { guest.on("open", () => guest.close()); return; }
    this.guests.add(guest);
    const drop = () => { this.guests.delete(guest); this.seats.delete(guest); };
    guest.on("close", drop);
    guest.on("error", () => { drop(); guest.close(); });
    guest.on("data", raw => {
      let message: { id?: unknown; request?: RoomRequest; have?: Version; seen?: number; who?: boolean; vote?: string; backup?: SavedRoom; at?: number };
      try {
        if (typeof raw !== "string" || raw.length > MAX_BACKUP) throw 0;
        message = JSON.parse(raw);
        if (!message || message.request && raw.length > MAX_REQUEST || !(message.request || message.who || message.vote || message.backup)) throw 0;
      } catch { drop(); guest.close(); return; }
      const { host } = this;
      if (!host || this.stopped) return;
      if (message.who) void guest.send(JSON.stringify({ host: this.instance }));
      else if (message.vote) void guest.send(JSON.stringify({ leading: true }));
      else if (message.request) {
        if (Number.isSafeInteger(message.seen) && message.seen! > host.room.revision) this.catchUp({ ...host.room, revision: message.seen! + 1 });
        const { token } = message.request, reply = host.handle(message.request), player = host.room.state.players.find(p => p.token === token), seat = this.seats.get(guest);
        void guest.send(JSON.stringify({ id: message.id, ...reply }));
        if (player && !seat) { this.seats.set(guest, { id: player.id, heardAt: Date.now(), board: undefined }); this.sendBackup(guest); }
        else if (seat) seat.heardAt = Date.now();
        if (player && message.have && isNewer(message.have, versionOf(host.room))) void guest.send(JSON.stringify({ want: true }));
      } else if (this.seats.has(guest)) {
        // This host came back to an old save, and a player has the game as it went on without them.
        const room = unpackBackup(message, this.code, host.room), mine = host.room;
        if (room && isNewer(room, mine) && room.state.players.some(p => p.id === mine.hostId)) this.catchUp({ ...room, hostId: mine.hostId, term: termOf(room) + 1, revision: Math.max(room.revision, mine.revision) + 1 });
      }
    });
  }
  private catchUp(room: SavedRoom) { this.host!.room = room; this.host!.awakeAt = Date.now(); this.host!.changed(room, false); }

  close(endRoom = false, linger = endRoom ? 500 : 0) {
    if (this.stopped) return;
    this.stopped = true; clearTimeout(this.timer); clearInterval(this.watch); this.events = silent();
    if (endRoom) { this.broadcast({ closed: true }); forgetRoom(this.code); }
    this.release?.();
    // Give the last message time to leave before the connections go.
    const { peer, door } = this; if (peer || door) setTimeout(() => { peer?.destroy(); door?.destroy(); }, linger);
  }
}

/**
 * Talks to the room in another player's browser. When the way there goes quiet, a second connection is opened
 * beside it, and whatever was unanswered is asked again. The host answers a repeated request without repeating it.
 */
export class GuestLink implements RoomLink {
  readonly hosting = false; readonly code: string; events = silent();
  factory: PeerFactory; peer: Peer | null = null; connection: DataConnection | null = null;
  connecting: Promise<DataConnection> | null = null; stopped = false; count = 0; heardAt = 0;
  /** Since when the host has not answered, or null while all is well. */
  silentSince: number | null = null;
  /** This player's copy of the game, and the latest change they were told of. */
  backup: SavedRoom | null; seen = 0; token = "";
  waiting = new Map<number, { text: string; resolve: (reply: RoomReply) => void; reject: (error: Error) => void }>();

  constructor(code: string, factory = newPeer) { this.code = code; this.factory = factory; this.backup = storedBackup(code); }

  /** Tries the room's own address again, without waiting for a result. */
  redial() { if (!this.stopped) this.refresh().catch(() => {}); }
  /** Opens a new connection. The old one stays in use until the new one works. */
  private refresh() {
    return this.connecting ??= this.dial().catch(raw => {
      const error = linkError(raw);
      if (!this.connection?.open) this.silentSince ??= Date.now();
      if (!this.connection?.open) for (const { reject } of this.waiting.values()) reject(error);
      throw error;
    }).finally(() => { this.connecting = null; });
  }

  private async dial() {
    const peer = await this.factory();
    if (this.stopped) { peer.destroy(); throw new LinkError("Left the room"); }
    return new Promise<DataConnection>((resolve, reject) => {
      let connection: DataConnection | undefined;
      const fail = (error: unknown) => { clearTimeout(timer); if (this.peer !== peer) peer.destroy(); reject(error); };
      const timer = setTimeout(() => fail(new LinkError("Couldn't connect to the host. One of your networks may be blocking it")), CONNECT_MS);
      peer.on("error", fail);
      peer.on("open", () => {
        // PeerJS reopens after a lost service connection; the link to the host is already there.
        if (connection) return;
        const next = connection = peer.connect(peerId(this.code), { reliable: true });
        next.on("open", () => { clearTimeout(timer); if (this.stopped) peer.destroy(); else this.adopt(peer, next); resolve(next); });
        next.on("error", fail);
        next.on("close", () => fail(new LinkError("The host's game closed")));
      });
    });
  }

  /** Uses this open connection from now on, and asks anything unanswered again through it. */
  adopt(peer: Peer, connection: DataConnection) {
    const old = this.peer; this.peer = peer; this.connection = connection;
    connection.on("data", raw => { if (this.connection === connection || !this.connection) this.receive(raw); });
    connection.on("iceStateChanged", state => { if (state === "disconnected" && this.connection === connection) this.check(); });
    connection.on("close", () => { if (this.connection === connection) this.lost(); });
    // Tells the host what this player knows, in case the host has come back to an older save.
    if (this.token) void connection.send(JSON.stringify({ id: 0, request: { token: this.token }, seen: this.seen, ...(this.backup ? { have: versionOf(this.backup) } : {}) }));
    for (const { text } of this.waiting.values()) void connection.send(text);
    old?.destroy();
  }

  /** Dials again straight away, so a dropped connection is usually back before anyone notices. */
  private lost() {
    const { peer } = this; this.peer = null; this.connection = null; peer?.destroy();
    this.silentSince ??= Date.now(); this.redial();
  }

  private receive(raw: unknown) {
    let message: { id?: number; changed?: number; closed?: boolean; goodbye?: boolean; want?: boolean; backup?: SavedRoom; at?: number } & Partial<RoomReply>;
    try { message = JSON.parse(String(raw)); } catch { return; }
    this.heardAt = Date.now(); this.silentSince = null;
    if (message.closed) this.events.closed();
    else if (message.goodbye) { const { peer } = this; this.peer = null; this.connection = null; this.silentSince = Date.now(); peer?.destroy(); this.events.goodbye?.(); }
    else if (message.backup) { const room = unpackBackup(message, this.code, this.backup); if (room) { this.seen = this.backup && sameGame(room, this.backup) ? Math.max(this.seen, room.revision) : room.revision; this.backup = room; storeBackup(room); } }
    else if (message.want) { if (this.backup) void this.connection?.send(JSON.stringify(packBackup(this.backup))); }
    else if (typeof message.changed === "number") { this.seen = Math.max(this.seen, message.changed); this.events.changed(message.changed); }
    else if (typeof message.id === "number") this.waiting.get(message.id)?.resolve({ status: Number(message.status), body: message.body });
  }

  async send(request: RoomRequest) {
    if (this.stopped) throw new LinkError("Left the room");
    this.token = request.token;
    const id = ++this.count, text = JSON.stringify({ id, request });
    let quiet: ReturnType<typeof setTimeout> | undefined, limit: ReturnType<typeof setTimeout> | undefined;
    try {
      return await new Promise<RoomReply>((resolve, reject) => {
        this.waiting.set(id, { text, resolve, reject });
        const sent = () => {
          quiet = setTimeout(() => { this.silentSince ??= Date.now() - QUIET_MS; this.redial(); }, QUIET_MS);
          limit = setTimeout(() => reject(new LinkError("The host isn't answering")), REPLY_MS);
        };
        if (this.connection?.open) { sent(); void this.connection.send(text); }
        else this.refresh().then(sent, reject);
      });
    } finally { clearTimeout(quiet); clearTimeout(limit); this.waiting.delete(id); }
  }

  check() {
    if (this.stopped || !this.connection) return;
    const since = Date.now();
    setTimeout(() => { if (!this.stopped && this.heardAt < since) this.refresh().catch(() => {}); }, CHECK_MS);
  }

  close() {
    if (this.stopped) return;
    this.stopped = true; this.events = silent();
    // Let a final "leave" go out first.
    setTimeout(() => {
      const { peer } = this; this.peer = null; this.connection = null; peer?.destroy();
      for (const { reject } of this.waiting.values()) reject(new LinkError("Left the room"));
    }, 300);
  }
}
