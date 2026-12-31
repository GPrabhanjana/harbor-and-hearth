import type { PublicState } from "./game.ts";
import { PLACE_MS, cardsLeaveAt, type Moves } from "./motion.ts";

/**
 * Real recordings of cards, dice, wood and water, cut by art/sounds.py. No music and no voices.
 * They stay short and quiet, and only follow something that also shows on the screen.
 */
export type Sound = "press" | "tick" | "card" | "spend" | "piece" | "dice" | "raider" | "turn" | "offer" | "award" | "win";

/** Common sounds have several recordings, so the same one is never heard twice in a row. */
export const TAKES: Record<Sound, number> = { press: 5, tick: 4, card: 4, spend: 4, piece: 3, dice: 4, raider: 2, turn: 1, offer: 1, award: 1, win: 1 };
export const SOUNDS = Object.keys(TAKES) as Sound[];
export const soundFile = (sound: Sound, take = 0) => `/sounds/${sound}${TAKES[sound] > 1 ? `-${take + 1}` : ""}.mp3`;
/** Only one of these sounds at a time. A more important one takes over; a less important one is left out. */
export const RANK: Record<Sound, number> = { press: 0, tick: 0, card: 1, spend: 1, offer: 2, piece: 3, raider: 3, dice: 3, turn: 4, award: 5, win: 6 };
export const DEFAULT_VOLUME = .5;
/** Only these answer a click. Sliders tick as they move instead. The sea, plain tiles, cards on show, panels and text boxes stay silent. */
export const PRESSABLE = 'button,a[href],select,summary,input[type="checkbox"],input[type="radio"],[role="button"]';
export const OWN_SOUND = "[data-own-sound]";
export const NOTCH_MS = 34;
const MOST_NOTCHES = 6;
/** The ticks of a slider that moves from one value to another: one for each notch it passes, a little higher towards the top. */
export function ratchet(from: number, to: number, range: { min: number; max: number; step: number }) {
  const step = range.step || 1, passed = Math.round(Math.abs(to - from) / step), count = Math.min(MOST_NOTCHES, passed);
  return Array.from({ length: count }, (_, i) => {
    const value = to - Math.sign(to - from) * step * (count - 1 - i);
    return { at: i * NOTCH_MS, rate: .9 + .24 * (value - range.min) / (range.max - range.min || 1) };
  });
}
/** Whether a click on this gives the soft tap: it must be something that works, and not set off a sound of its own. */
export const taps = (target: Pick<Element, "closest"> | null | undefined) => {
  const control = target?.closest?.(PRESSABLE);
  return !!control && !control.matches(":disabled") && !target!.closest(OWN_SOUND);
};

/** The home page: a calm sea, and now and then a gull far off. */
export const SEA = { file: "/sounds/sea.mp3", loopStart: .5, loopEnd: 40.5 };
export const GULLS = ["/sounds/gull-1.mp3", "/sounds/gull-2.mp3", "/sounds/gull-3.mp3"];
export const FIRST_GULL_S = [7, 14] as const, NEXT_GULL_S = [25, 60] as const;

/** A bonus worth two points that has just changed hands, or been lost by everyone. */
export type AwardChange = { kind: "road" | "army"; owner: string | null; from: string | null };
export const sameTable = (prev: PublicState, next: PublicState) => prev.code === next.code && prev.createdAt === next.createdAt && prev.revision < next.revision;
export function awardsBetween(prev: PublicState, next: PublicState): AwardChange[] {
  if (!sameTable(prev, next)) return [];
  const changes: AwardChange[] = [];
  if (prev.longestRoadOwner !== next.longestRoadOwner) changes.push({ kind: "road", owner: next.longestRoadOwner, from: prev.longestRoadOwner });
  if (prev.largestArmyOwner !== next.largestArmyOwner) changes.push({ kind: "army", owner: next.largestArmyOwner, from: prev.largestArmyOwner });
  return changes;
}

/** The one sound for whatever just happened: the most important thing about it. */
function eventBetween(prev: PublicState, next: PublicState, moves: Moves): Sound | null {
  const me = next.me;
  if (next.status === "finished") return prev.status === "finished" ? null : "win";
  if (next.status !== "playing") return null;
  if (awardsBetween(prev, next).some(change => change.owner)) return "award";
  const turn = next.players[next.turnIndex]?.id === me && (prev.status !== "playing" || prev.players[prev.turnIndex]?.id !== me);
  // The clock can roll for someone and pass the turn to you in one step. Then being called to the table matters more.
  if (moves.rolled && !turn) return "dice";
  if (turn || next.pendingDiscards?.[me] && !prev.pendingDiscards?.[me]) return "turn";
  if (prev.robberTile && prev.robberTile !== next.robberTile) return "raider";
  if (moves.fresh.length) return "piece";
  // Someone wants to trade with you, or has just said yes to your offer.
  if (!next.players.some(p => p.id === me)) return null;
  if (next.offers.some(offer => offer.from === me && offer.acceptedBy?.some(id => !prev.offers.find(old => old.id === offer.id)?.acceptedBy?.includes(id)))) return "offer";
  return next.offers.some(offer => offer.from !== me && (!offer.target || offer.target === me) && !prev.offers.some(old => old.id === offer.id)) ? "offer" : null;
}
/** Cards coming to the viewer, or leaving them. Everyone hears a progress card being played. */
function cardsBetween(me: string, moves: Moves): Sound | null {
  const mine = (place: Moves["flights"][number]["to"]) => place.at === "player" && place.id === me;
  if (moves.flights.some(flight => mine(flight.to))) return "card";
  return moves.flights.some(flight => mine(flight.from) || flight.to.at === "table") ? "spend" : null;
}

/** How long each event needs to itself before a card may follow, and how long a card needs before an event. */
const EVENT_MS: Partial<Record<Sound, number>> = { dice: 800, raider: 700, piece: 250 }, CARD_MS = 200;
export type Cue = { sound: Sound; at: number };
/**
 * What the viewer hears for one update, in milliseconds after it: the event, and any cards of theirs that move
 * before or after it. A card that would overlap the event is left out, so two sounds never play together.
 */
export function cuesBetween(prev: PublicState, next: PublicState, moves: Moves): Cue[] {
  if (!sameTable(prev, next) || prev.me !== next.me) return [];
  const event = eventBetween(prev, next, moves), cards = cardsBetween(next.me, moves);
  const main = event && { sound: event, at: moves.fresh.length || event === "raider" ? PLACE_MS : 0 }, card = cards && { sound: cards, at: cardsLeaveAt(prev, next, moves) };
  if (!main || !card) return [main || card].filter(cue => !!cue);
  if (card.at + CARD_MS <= main.at) return [card, main];
  return card.at >= main.at + (EVENT_MS[main.sound] ?? Infinity) ? [main, card] : [main];
}
