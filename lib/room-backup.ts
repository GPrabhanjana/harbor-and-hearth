import type { GameState, Player } from "./game.ts";
import { shiftTimes, type SavedRoom } from "./room-host.ts";

/**
 * Every player keeps a copy of the whole game, so any of them can carry it on when the host goes.
 * The copy is not locked: a determined player could read the others' cards in it, as the host always could.
 */
export type Backup = { backup: SavedRoom; at: number };

/** Enough to recognise a move that is repeated because its answer was lost. */
const RECEIPTS = 24, LOG = 80;
/** The board is most of a copy and never changes during a game, so it is left out once a player has it. */
export function packBackup(room: SavedRoom, withBoard = true): Backup {
  const { state } = room;
  return { at: Date.now(), backup: { ...room, state: { ...state, board: withBoard ? state.board : null, log: state.log.slice(-LOG), processedActions: state.processedActions?.slice(-RECEIPTS) } } };
}
/** Puts the sender's times on this device's clock, since the two can be minutes apart. Returns null for anything that is not a copy of this room. */
export function unpackBackup(message: Partial<Backup>, code: string, known?: SavedRoom | null): SavedRoom | null {
  const room = message.backup, state = room?.state;
  if (!room || !state || state.code !== code || !Array.isArray(state.players) || !Number.isSafeInteger(room.revision) || !Number.isFinite(message.at)) return null;
  if (!state.board && known && sameGame(room, known)) state.board = known.state.board;
  if (!state.board && state.status !== "lobby") return null;
  const drift = Date.now() - message.at!;
  shiftTimes(state, drift); room.savedAt += drift;
  return room;
}

/** Counts how often the game has changed hosts. A later host's game always wins over an earlier one's. */
export const termOf = (room: Pick<SavedRoom, "term">) => room.term ?? 0;
/** A room code can be used again for another game. */
export const sameGame = (a: SavedRoom, b: SavedRoom) => a.gameId === b.gameId;
export type Version = Pick<SavedRoom, "gameId" | "term" | "revision" | "hostId">;
export const versionOf = ({ gameId, term, revision, hostId }: SavedRoom): Version => ({ gameId, term, revision, hostId });
export function isNewer(a: Version, b: Version) {
  return a.gameId === b.gameId && (termOf(a) > termOf(b) || termOf(a) === termOf(b) && a.hostId === b.hostId && a.revision > b.revision);
}

/** Who takes over, in order: whoever joined first, leaving players who were away until last. */
export function successors({ state, hostId }: SavedRoom): Player[] {
  return state.players.filter(p => p.id !== hostId).sort((a, b) => Number(b.connected) - Number(a.connected) || a.joinedAt - b.joinedAt);
}
/** More than half of those playing must agree. Two groups that lost sight of each other can then never both carry on. */
export function hasMajority(state: GameState, agreed: Set<string>) {
  const playing = state.players.filter(p => p.connected || agreed.has(p.id));
  return playing.filter(p => agreed.has(p.id)).length > playing.length / 2;
}
/** Two players can't outvote each other, so the one left waits, unless the host said goodbye. */
export const canTakeOver = (room: SavedRoom) => hasMajority(room.state, new Set(successors(room).map(p => p.id)));

const BACKUP_KEY = "harbor-backup-";
export function storedBackup(code: string): SavedRoom | null {
  try { return JSON.parse(localStorage.getItem(BACKUP_KEY + code) || "null"); } catch { return null; }
}
export function storeBackup(room: SavedRoom) { try { localStorage.setItem(BACKUP_KEY + room.state.code, JSON.stringify(room)); } catch { /* It still works from memory until the page closes. */ } }
export function forgetBackup(code: string) { try { localStorage.removeItem(BACKUP_KEY + code); } catch { /* Nothing was stored. */ } }
export function forgetOldBackups(lifetime: number) {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(BACKUP_KEY)) {
      const code = key.slice(BACKUP_KEY.length), room = storedBackup(code);
      if (!room || !(Date.now() - room.savedAt < lifetime)) forgetBackup(code);
    }
  } catch { /* Storage is unavailable. */ }
}
