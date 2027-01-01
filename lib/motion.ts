import { RESOURCES, type Inventory, type PublicState, type Resource } from "./game.ts";

/** A place on the table that something can leave from or arrive at. */
export type Place = { at: "tile"; id: string } | { at: "player"; id: string } | { at: "bank" } | { at: "deck" } | { at: "table" };
export type Card = Resource | "progress" | "hidden";
export type Flight = { card: Card; count: number; from: Place; to: Place };
export type Moves = { rolled: boolean; tiles: string[]; flights: Flight[]; fresh: string[] };

// Short moves with an ease-out, and one step at a time: dice settle, tiles light up, cards travel.
export const DICE_MS = 650;
export const HARVEST_MS = 300;
export const FLIGHT_MIN_MS = 320;
export const FLIGHT_MAX_MS = 560;
/** The hand has made room by the time the quickest card lands. */
export const SLIDE_MS = FLIGHT_MIN_MS;
/** Pieces and the raider answer a click, so they arrive quickly. Matches table.css. */
export const PLACE_MS = 240;
/** Cards wait for what earns them: a first town to stand, or the raider to settle before it steals. */
export const TOWN_MS = 500, STEAL_MS = 960;
export const FLIGHT_STAGGER_MS = 70;
export const MAX_CARDS_PER_FLIGHT = 4;

/** Longer trips take a little longer, inside a range that never feels slow. */
export const flightDuration = (distance: number) =>
  Math.round(Math.min(FLIGHT_MAX_MS, FLIGHT_MIN_MS + Math.max(0, distance) * 0.28));

/** When the cards of one update start to move. */
export function cardsLeaveAt(prev: PublicState, next: PublicState, moves: Moves) {
  if (moves.rolled) return DICE_MS + HARVEST_MS;
  if (prev.robberTile && prev.robberTile !== next.robberTile) return STEAL_MS;
  return prev.stage === "setup" && moves.fresh.length ? TOWN_MS : 0;
}

const none = (): Inventory => ({ lumber: 0, brick: 0, grain: 0, wool: 0, ore: 0 });
const total = (cards: Inventory) => RESOURCES.reduce((n, r) => n + cards[r], 0);
const player = (id: string): Place => ({ at: "player", id });

/** The same shortage rule as the game: a bank that cannot pay several players pays none of them. */
export function harvest(prev: PublicState, sum: number): { tiles: string[]; flights: Flight[] } {
  const rows: { tile: string; resource: Resource; owner: string; count: number }[] = [], tiles: string[] = [];
  for (const tile of prev.board?.tiles || []) {
    if (tile.number !== sum || tile.id === prev.robberTile || tile.terrain === "desert") continue;
    tiles.push(tile.id);
    for (const building of prev.buildings) if (tile.vertices.includes(building.vertex))
      rows.push({ tile: tile.id, resource: tile.terrain, owner: building.owner, count: building.kind === "city" ? 2 : 1 });
  }
  const flights: Flight[] = [];
  for (const resource of RESOURCES) {
    const owed = rows.filter(row => row.resource === resource), demand = owed.reduce((n, row) => n + row.count, 0);
    let left = prev.bank[resource];
    if (demand > left && new Set(owed.map(row => row.owner)).size > 1) continue;
    for (const row of owed) {
      const count = Math.min(row.count, left); left -= count;
      if (count) flights.push({ card: resource, count, from: { at: "tile", id: row.tile }, to: player(row.owner) });
    }
  }
  return { tiles, flights };
}

/** What visibly moved between two views of the same game. Only public counts and the viewer's own cards are used. */
export function movesBetween(prev: PublicState, next: PublicState): Moves {
  const moves: Moves = { rolled: false, tiles: [], flights: [], fresh: [] };
  if (prev.code !== next.code || prev.createdAt !== next.createdAt || prev.revision >= next.revision || !prev.board || !next.board || next.status === "lobby") return moves;
  const built = new Map(prev.buildings.map(b => [b.vertex, b.kind])), roads = new Set(prev.roads.map(r => r.edge));
  moves.fresh = [...next.buildings.filter(b => built.get(b.vertex) !== b.kind).map(b => b.vertex), ...next.roads.filter(r => !roads.has(r.edge)).map(r => r.edge)];
  const thrown = next.lastRoll?.dice || next.dice;
  // Counted, because a turn played by the clock rolls and ends in one step. Tables from before the count go by the turn.
  moves.rolled = next.lastRoll ? next.lastRoll.count !== prev.lastRoll?.count : !!next.dice && (!prev.dice || prev.turnIndex !== next.turnIndex);

  const bank = none(); for (const r of RESOURCES) bank[r] = next.bank[r] - prev.bank[r];
  const counts = next.players.map(p => ({ id: p.id, change: p.resourceCount - (prev.players.find(old => old.id === p.id)?.resourceCount ?? p.resourceCount) }));
  const changed = counts.filter(p => p.change), paid = Object.fromEntries(next.players.map(p => [p.id, 0]));
  const quietBank = RESOURCES.every(r => !bank[r]);

  if (moves.rolled) {
    const sum = thrown![0] + thrown![1];
    if (sum === 7) return moves;
    const { tiles, flights } = harvest(prev, sum);
    moves.tiles = tiles;
    for (const flight of flights) if (flight.to.at === "player") paid[flight.to.id] += flight.count;
    // If a refresh skipped a step, the sums will not agree; showing nothing beats showing something false.
    if (counts.every(p => paid[p.id] === p.change)) moves.flights = flights;
    return moves;
  }

  if (prev.stage === "setup") {
    const spot = next.buildings.find(b => !built.has(b.vertex));
    if (spot && !quietBank) for (const tile of prev.board.tiles) {
      if (tile.terrain !== "desert" && tile.vertices.includes(spot.vertex) && bank[tile.terrain] < 0)
        moves.flights.push({ card: tile.terrain, count: 1, from: { at: "tile", id: tile.id }, to: player(spot.owner) });
    }
    return moves;
  }

  const accepted = next.log.slice(-3).find(item => item.kind === "event" && / accepted .*trade\.$/.test(item.text) && !prev.log.some(old => old.id === item.id));
  if (accepted?.playerId && quietBank) {
    const taker = accepted.playerId;
    const offer = prev.offers.find(o => !next.offers.some(left => left.id === o.id) && o.from !== taker && (!o.target || o.target === taker) &&
      counts.find(p => p.id === taker)!.change === total(o.give) - total(o.receive) && accepted.text.endsWith(` accepted ${next.players.find(p => p.id === o.from)?.name}'s trade.`));
    if (offer) for (const r of RESOURCES) {
      if (offer.give[r]) moves.flights.push({ card: r, count: offer.give[r], from: player(offer.from), to: player(taker) });
      if (offer.receive[r]) moves.flights.push({ card: r, count: offer.receive[r], from: player(taker), to: player(offer.from) });
    }
    return moves;
  }

  const mine = next.resourceEvents?.filter(e => e.playerId === next.me && !prev.resourceEvents?.some(old => old.id === e.id)) || [];
  if (quietBank) {
    // Raider and monopoly: cards pass straight between players.
    const gainers = changed.filter(p => p.change > 0), losers = changed.filter(p => p.change < 0);
    if (gainers.length === 1 && losers.length && losers.reduce((n, p) => n - p.change, 0) === gainers[0].change) {
      const seen = RESOURCES.filter(r => mine.some(e => e.changes[r])), involved = gainers[0].id === next.me;
      for (const loser of losers) moves.flights.push({ card: seen.length === 1 && (involved || loser.id === next.me) ? seen[0] : "hidden", count: -loser.change, from: player(loser.id), to: player(gainers[0].id) });
    }
  } else if (changed.length === 1) {
    // One player and the bank: paying, exchanging, discarding or drawing from the supply.
    const who = player(changed[0].id);
    for (const r of RESOURCES) if (bank[r] > 0) moves.flights.push({ card: r, count: bank[r], from: who, to: { at: "bank" } });
    for (const r of RESOURCES) if (bank[r] < 0) moves.flights.push({ card: r, count: -bank[r], from: { at: "bank" }, to: who });
  }
  if (next.devDeck.length < prev.devDeck.length) {
    const buyer = next.players.find(p => p.devCardCount > (prev.players.find(old => old.id === p.id)?.devCardCount ?? 0));
    if (buyer) moves.flights.push({ card: "progress", count: 1, from: { at: "deck" }, to: player(buyer.id) });
  }
  // A played progress card is laid down in the middle, where everyone sees it.
  const played = next.players.find(p => p.devCardCount < (prev.players.find(old => old.id === p.id)?.devCardCount ?? 0));
  if (played) moves.flights.push({ card: "progress", count: 1, from: player(played.id), to: { at: "table" } });
  return moves;
}

/** Cards already counted in the new state but still on their way, so a hand never shows a card twice. */
export function arriving(flights: Flight[], playerId: string): Inventory {
  const cards = none();
  for (const flight of flights) if (flight.to.at === "player" && flight.to.id === playerId && flight.card !== "hidden" && flight.card !== "progress") cards[flight.card] += flight.count;
  return cards;
}
