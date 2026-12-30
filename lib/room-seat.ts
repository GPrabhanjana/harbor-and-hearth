import type { DataConnection, Peer } from "peerjs";
import type { PublicState } from "./game.ts";
import type { RoomSession } from "./room-client.ts";
import { newToken, randomCode, shiftTimes, type RoomReply, type RoomRequest, type SavedRoom } from "./room-host.ts";
import { canTakeOver, forgetOldBackups, hasMajority, isNewer, packBackup, successors, termOf, unpackBackup } from "./room-backup.ts";
import { errorType, forgetOldRooms, GuestLink, HostLink, LinkError, linkError, newPeer, peerId, reachOut, ROOM_LIFETIME_MS, savedRoom, silent, type PeerFactory, type RoomLink } from "./room-link.ts";

/** A host who is gone this long is replaced. Shorter gaps are usually Wi-Fi drops or a page being reloaded. */
const GONE_MS = 20_000;
/** If the first in line can't gather enough players, for example because some can't reach them, the next one tries. */
const ROUND_MS = 15_000, KNOCK_MS = 5_000, PAUSE_MS = 1_000;
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
/** Where players meet while there is no host. Only used until one of them has taken over the room's own address. */
const meetingPlace = (code: string, playerId: string) => peerId(code) + "-" + playerId;
type Vote = { connection: DataConnection; room: SavedRoom | null; seen: number };

/**
 * A seat at the table, whoever runs the room. When the host goes, the players left agree on the next one in line,
 * who carries on from their copy of the game. A host who comes back finds the new one and becomes a normal player.
 */
export class SeatLink implements RoomLink {
  readonly code: string; events = silent(); factory: PeerFactory; inner: HostLink | GuestLink;
  stopped = false; choosing = false; token = ""; watch: ReturnType<typeof setInterval>;

  constructor(code: string, factory = newPeer, inner?: HostLink | GuestLink) {
    this.code = code; this.factory = factory;
    this.inner = this.follow(inner ?? (savedRoom(code) ? new HostLink(code, factory) : new GuestLink(code, factory)));
    this.watch = setInterval(() => {
      const { inner } = this;
      if (inner instanceof GuestLink && inner.silentSince !== null && Date.now() - inner.silentSince > GONE_MS) void this.chooseHost(inner);
    }, 1_000);
  }
  get hosting() { return this.inner instanceof HostLink; }

  private follow(inner: HostLink | GuestLink) {
    this.inner = inner;
    inner.events = {
      changed: revision => this.events.changed(revision), closed: () => this.events.closed(), reachable: open => this.events.reachable(open),
      goodbye: () => { if (inner instanceof GuestLink) void this.chooseHost(inner); },
      replaced: () => { this.follow(new GuestLink(this.code, this.factory)); this.events.moved?.(false); },
    };
    return inner;
  }

  async send(request: RoomRequest): Promise<RoomReply> {
    this.token = request.token;
    for (;;) {
      const { inner } = this;
      if (this.choosing && inner instanceof GuestLink && inner.silentSince !== null) throw new LinkError("The host is gone. Choosing a new one");
      // Asking the new host again is safe: a move that was already made is recognised and not repeated.
      try { return await inner.send(request); } catch (error) { if (inner === this.inner || this.stopped) throw error; }
    }
  }
  check(networkChanged = false) { if (this.inner instanceof HostLink) this.inner.check(networkChanged); else this.inner.check(); }
  /** The host leaves and the others carry on. False if nobody is there to take over. */
  handOver() { return this.inner instanceof HostLink && this.inner.handOver(); }
  close(endRoom = false) { if (this.stopped) return; this.stopped = true; clearInterval(this.watch); this.events = silent(); this.inner.close(endRoom); }

  private async chooseHost(guest: GuestLink) {
    const room = guest.backup, me = room?.state.players.find(p => p.token === this.token);
    if (this.choosing || !room || !me || !canTakeOver(room)) return;
    this.choosing = true;
    const line = successors(room), votes = new Map<string, Vote>(), begin = Date.now(), lostAt = guest.silentSince ?? begin;
    let door: Peer | null = null, away = false, led: HostLink | null = null;
    // Reaching any host ends this: the old one is back, or someone has already taken over.
    const open = () => !this.stopped && !led && this.inner === guest && guest.silentSince !== null;

    const lead = async () => {
      if (away || !open() || !door) return;
      const present = [...votes].filter(([, vote]) => vote.connection.open), rooms = [guest.backup!, ...present.flatMap(([, vote]) => vote.room ?? [])];
      const latest = rooms.reduce((best, next) => isNewer(next, best) ? next : best);
      const agreed = new Set([me.id, ...latest.state.players.filter(p => present.some(([token]) => token === p.token)).map(p => p.id)]);
      if (!latest.state.players.some(p => p.id === me.id) || !hasMajority(latest.state, agreed)) return;
      const host = led = new HostLink(this.code, this.factory), next = structuredClone(latest), outage = Date.now() - lostAt;
      // The time without a host counts against nobody.
      shiftTimes(next.state, outage); next.savedAt = Date.now();
      next.hostId = me.id; next.term = termOf(latest) + 1; next.revision = Math.max(latest.revision, guest.seen, ...present.map(([, vote]) => vote.seen)) + 1;
      if (next.state.status === "lobby") next.state.ownerId = me.id;
      const said = next.state.log.at(-1);
      if (said?.kind === "event" && said.text === me.name + " is now room owner.") next.state.log.pop();
      next.state.log.push({ id: crypto.randomUUID(), at: Date.now(), kind: "event", text: me.name + " now hosts the game." });
      if (!await host.takeOver(next, door, present.map(([, vote]) => vote.connection)) || this.stopped) { led = null; host.close(); return; }
      this.follow(host); guest.close(); this.events.moved?.(true);
    };

    const openDoor = async () => {
      if (door && !door.destroyed && !door.disconnected) return;
      door?.destroy(); door = null;
      const peer = await this.factory(meetingPlace(this.code, me.id), me.token);
      const ready = await new Promise<boolean>(resolve => { const timer = setTimeout(() => resolve(false), KNOCK_MS); peer.on("open", () => { clearTimeout(timer); resolve(true); }); peer.on("error", () => { clearTimeout(timer); resolve(false); }); });
      if (!ready || !open()) { peer.destroy(); return; }
      door = peer;
      peer.on("connection", connection => {
        if (led) { led.welcome(connection); return; }
        connection.on("data", raw => {
          if (led) return;
          try {
            const message = JSON.parse(String(raw)), voter = room.state.players.find(p => p.token === message.vote);
            if (!voter || voter.id === me.id) throw 0;
            votes.set(voter.token, { connection, room: message.backup ? unpackBackup(message, this.code, guest.backup) : null, seen: Number(message.seen) || 0 });
          } catch { connection.close(); return; }
          void lead();
        });
      });
    };

    /** Agrees to this player hosting. True once they do. */
    const vote = async (candidate: string, until: number) => {
      const call = await reachOut(this.factory, meetingPlace(this.code, candidate), KNOCK_MS).catch(() => null);
      if (!call) return false;
      const { peer, connection } = call;
      away = true;
      const won = await new Promise<boolean>(resolve => {
        const poll = setInterval(() => { if (!open() || Date.now() > until || !connection.open) done(false); }, 250), done = (value: boolean) => { clearInterval(poll); resolve(value); };
        connection.on("data", raw => { try { if (JSON.parse(String(raw)).leading) done(true); } catch { /* Not for us. */ } });
        void connection.send(JSON.stringify({ vote: me.token, seen: guest.seen, ...packBackup(guest.backup!) }));
      });
      away = false;
      if (won && open()) { guest.adopt(peer, connection); return true; }
      peer.destroy(); return false;
    };

    try {
      while (open()) {
        guest.redial();
        await openDoor().catch(() => {});
        const round = Math.floor((Date.now() - begin) / ROUND_MS), until = begin + (round + 1) * ROUND_MS, first = round % line.length;
        for (const { id } of [...line.slice(first), ...line.slice(0, first)]) if (id === me.id || !open() || await vote(id, until)) break;
        await lead();
        await pause(PAUSE_MS);
      }
    } finally {
      this.choosing = false;
      if (!led) { (door as Peer | null)?.destroy(); if (!this.stopped && this.inner === guest) this.events.moved?.(false); }
    }
  }
}

export type Entry = { session: RoomSession; state: PublicState; link: SeatLink };

export async function createRoom(name: string, factory = newPeer): Promise<Entry> {
  forgetOldRooms(); forgetOldBackups(ROOM_LIFETIME_MS);
  for (let attempt = 1; ; attempt++) {
    const inner = new HostLink(randomCode(), factory);
    try { await inner.create(name, { mapSize: "standard" }); }
    catch (error) {
      if (errorType(error) === "unavailable-id" && attempt < 5) continue;
      throw errorType(error) === "browser-incompatible" ? linkError(error) : new LinkError("Couldn't open a room. Check your internet connection and try again.");
    }
    const { host } = inner, token = host!.hostToken;
    return { link: new SeatLink(inner.code, factory, inner), session: { code: inner.code, token, playerId: host!.room.hostId }, state: host!.handle({ token }).body as PublicState };
  }
}

/** Takes back a saved seat if it is still valid, otherwise asks the host for a new one. */
export async function joinRoom(code: string, name: string, token: string, seat?: RoomSession | null, link = new SeatLink(code), watch = false): Promise<Entry> {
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
export { forgetRoom, savedRoom } from "./room-link.ts";
export { newToken };
