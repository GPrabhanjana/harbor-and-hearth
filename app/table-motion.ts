"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { RESOURCES, type Inventory, type PublicState, type Resource } from "@/lib/game";
import { DICE_MS, FLIGHT_STAGGER_MS, MAX_CARDS_PER_FLIGHT, PLACE_MS, arriving, cardsLeaveAt, flightDuration, movesBetween, type Card, type Place } from "@/lib/motion";
import { cuesBetween } from "@/lib/sounds";
import { drawnCard } from "./progress-cards";
import { playSound } from "./table-sound";

const none = (): Inventory => ({ lumber: 0, brick: 0, grain: 0, wool: 0, ore: 0 });
/** The width of .flight-card in table.css. */
const CARD_WIDTH = 52;
const EASE = "cubic-bezier(.3,0,.1,1)";
type Point = { x: number; y: number; width: number };
/** How long a drawn progress card stays in front of its owner before it goes to the hand. */
const LIFT_MS = 420, READ_MS = 2100;
/** What has not landed yet: `mine` and `cards` for the viewer, `players` and `decks` for the counts on each seat. Room opens in the hand for `coming` and `comingCards` when they set off. */
export type Held = { mine: Inventory; coming: Inventory; cards: string[]; comingCards: number; players: Record<string, number>; decks: Record<string, number> };
export type Reveal = { card: string; key: number; leaving?: boolean };
const nothing = (): Held => ({ mine: none(), coming: none(), cards: [], comingCards: 0, players: {}, decks: {} });
/** Where the top card of a stack rests, from the layout, so a hand that is still sliding does not matter. */
function handSlot(root: HTMLElement | null, card: string): { element: HTMLElement; point: Point } | undefined {
  const element = [...root?.querySelectorAll<HTMLElement>(`[data-hand="${card}"]`) || []].find(node => node.offsetWidth), hand = element?.offsetParent, face = element?.querySelector<HTMLElement>(".resource-card");
  if (!element || !hand || !face) return;
  const box = hand.getBoundingClientRect(), width = face.offsetWidth;
  return { element, point: { x: box.left + hand.clientLeft - hand.scrollLeft + element.offsetLeft + element.offsetWidth - width / 2, y: box.top + hand.clientTop + element.offsetTop + element.offsetHeight / 2, width } };
}
const center = (rect: DOMRect): Point => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, width: rect.width });

/**
 * Every movement starts where the thing was and ends where it now belongs. Cards still travelling are
 * held back from the hand and the player counts, so the card that lands is the one that then appears.
 * The hand makes room only as a card sets off, and slides open while it flies.
 */
export function useTableMotion(game: PublicState, table: RefObject<HTMLElement | null>, layer: RefObject<HTMLDivElement | null>) {
  const previous = useRef(game), timers = useRef(new Set<ReturnType<typeof setTimeout>>()), handSpots = useRef<Record<string, Point>>({});
  const [held, setHeld] = useState<Held>(nothing), [reveal, setReveal] = useState<Reveal | null>(null);
  // Flights wait here until the hand has made room, so they can aim at the exact spot. `sitting` changes with the viewer's seat.
  const ready = useRef<(() => void)[]>([]), sitting = useRef(0);
  const [lit, setLit] = useState<string[]>([]), [fresh, setFresh] = useState<string[]>([]), [roll, setRoll] = useState(0), [settling, setSettling] = useState(false);

  const later = useCallback((ms: number, run: () => void) => {
    const timer = setTimeout(() => { timers.current.delete(timer); run(); }, ms);
    timers.current.add(timer);
  }, []);
  useEffect(() => { const pending = timers.current, stage = layer.current; return () => { pending.forEach(clearTimeout); pending.clear(); stage?.querySelectorAll(".flying").forEach(node => node.remove()); }; }, [layer]);

  // Runs before the effect below, so a flight added there waits for the render in which its place is open.
  useLayoutEffect(() => { ready.current.splice(0).forEach(run => run()); });
  useLayoutEffect(() => {
    const prev = previous.current, root = table.current;
    previous.current = game;
    // An upright road has no width of its own, so either side counts as being on screen.
    const visible = (selector: string) => [...root?.querySelectorAll(selector) || []].find(node => { const { width, height } = node.getBoundingClientRect(); return width > 0 || height > 0; });
    const spots = handSpots.current;
    if (prev !== game && prev.me === game.me && root) {
      const moves = movesBetween(prev, game), quiet = document.hidden || matchMedia("(prefers-reduced-motion:reduce)").matches;
      if (moves.rolled) setRoll(n => n + 1);
      // Nothing that depends on the result appears until the dice have stopped.
      if (moves.rolled && !quiet) { setSettling(true); later(DICE_MS, () => setSettling(false)); }
      // Sounds follow one another and never overlap. In a hidden tab only a call back to the table is heard.
      const cues = cuesBetween(prev, game, moves), main = cues.find(cue => cue.sound !== "card" && cue.sound !== "spend") || cues[0];
      if (!quiet) for (const cue of cues) { if (cue.at) later(cue.at, () => playSound(cue.sound)); else playSound(cue.sound); }
      else if (main && (!document.hidden || ["turn", "offer", "win"].includes(main.sound))) playSound(main.sound);
      const start = quiet ? 0 : cardsLeaveAt(prev, game, moves);
      if (moves.tiles.length) { later(quiet ? 0 : DICE_MS, () => setLit(moves.tiles)); later(start + 1400, () => setLit([])); }
      if (!quiet && layer.current) {
        const stage = layer.current;
        const find = (place: Place, card: Card): { element?: Element; point?: Point } => {
          const mine = place.at === "player" && place.id === game.me;
          if (mine && spots[card]) return { point: spots[card] };
          const element = visible(place.at === "tile" ? `[data-tile="${place.id}"]` : place.at === "table" ? ".board-svg" : place.at === "deck" ? '[data-bank="progress"]' : place.at === "bank" ? `[data-bank="${card}"]` : mine ? `[data-hand="${card}"]` : `[data-player="${place.id}"]`)
            || (mine ? visible(".table-hand") : undefined);
          return { element, point: element && center(element.getBoundingClientRect()) };
        };
        const travel = (template: string, from: Point, to: { element?: Element; point: Point }, delay: number, sizes: [number, number], land?: () => void, tint?: string, time?: number) => {
          const node = stage.querySelector<HTMLElement>(`[data-flight="${template}"]`)?.cloneNode(true) as HTMLElement | undefined;
          if (!node) { land?.(); return; }
          node.removeAttribute("data-flight"); node.className += " flying"; if (tint) node.style.color = tint;
          stage.append(node);
          const duration = time ?? flightDuration(Math.hypot(to.point.x - from.x, to.point.y - from.y));
          const at = (p: Point, scale: number) => ({ opacity: 1, transform: `translate(${p.x}px,${p.y}px) translate(-50%,-50%) scale(${scale})` });
          node.animate([at(from, sizes[0]), at(to.point, sizes[1])], { duration, delay, easing: EASE, fill: "forwards" });
          later(delay + duration, () => {
            node.remove(); land?.();
            if (to.element instanceof HTMLElement && !to.element.matches(".board-svg")) to.element.animate([{ scale: "1.1" }, { scale: "1" }], { duration: 160, easing: "ease-out" });
          });
        };

        // Pieces go from the button (or the builder's panel) to their spot on the board.
        for (const id of moves.fresh) {
          const building = game.buildings.find(b => b.vertex === id), owner = building?.owner || game.roads.find(r => r.edge === id)?.owner, kind = building?.kind || "road";
          const from = owner === game.me ? visible(`[data-build="${kind}"]`) : visible(`[data-player="${owner}"]`), spot = visible(`[data-spot="${id}"]`);
          if (from && spot) travel(kind, center(from.getBoundingClientRect()), { point: center(spot.getBoundingClientRect()) }, 0, [1, .7], undefined, game.players.find(p => p.id === owner)?.color, PLACE_MS);
        }

        const mine = arriving(moves.flights, game.me), players: Record<string, number> = {}, decks: Record<string, number> = {}, seat = sitting.current;
        const toMe = (place: Place) => place.at === "player" && place.id === game.me;
        // The viewer's own new progress card makes a longer trip, below: it is turned over on the way.
        const drawn = drawnCard(prev, game);
        const flights = moves.flights.filter(flight => !(drawn && flight.card === "progress" && toMe(flight.to))).map(flight => ({ flight, from: find(flight.from, flight.card), to: find(flight.to, flight.card) })).filter(({ flight, from, to }) => {
          if (from.point && to.point) return true;
          if (toMe(flight.to) && flight.card in mine) mine[flight.card as Resource] -= flight.count;
          return false;
        });
        for (const { flight } of flights) if (flight.to.at === "player") { const counts = flight.card === "progress" ? decks : players; counts[flight.to.id] = (counts[flight.to.id] || 0) + flight.count; }
        if (drawn) decks[game.me] = 1;
        if (flights.length || drawn) setHeld(now => ({ ...now, mine: add(now.mine, mine, 1), cards: drawn ? [...now.cards, drawn] : now.cards, players: merge(now.players, players, 1), decks: merge(now.decks, decks, 1) }));
        const launch = () => {
          let order = 0;
          for (const { flight, from, to } of flights) {
            const shown = Math.min(flight.count, MAX_CARDS_PER_FLIGHT), toHand = toMe(flight.to), fromHand = toMe(flight.from);
            const slot = toHand ? handSlot(table.current, flight.card) : undefined, goal = slot || to as { element?: Element; point: Point };
            for (let i = 0; i < shown; i++) {
              const share = i === shown - 1 ? flight.count - shown + 1 : 1;
              const landed = () => {
                if (flight.to.at !== "player" || seat !== sitting.current) return;
                const id = flight.to.id, one = none();
                if (flight.card === "progress") { setHeld(now => ({ ...now, decks: merge(now.decks, { [id]: share }, -1) })); return; }
                if (toHand && flight.card !== "hidden") one[flight.card] = share;
                setHeld(now => ({ ...now, mine: add(now.mine, one, -1), coming: add(now.coming, one, -1), players: merge(now.players, { [id]: share }, -1) }));
              };
              // A card is the size of the ones in the hand when it leaves or joins them.
              travel(flight.card, from.point!, goal, Math.min(order++ * FLIGHT_STAGGER_MS, 700), [fromHand ? from.point!.width / CARD_WIDTH : .6, slot ? slot.point.width / CARD_WIDTH : flight.to.at === "table" ? 1 : .5], landed);
            }
          }
        };
        if (flights.length) {
          const go = () => { if (seat !== sitting.current) return; ready.current.push(launch); setHeld(now => ({ ...now, coming: add(now.coming, mine, 1) })); };
          if (start) later(start, go); else go();
        }

        if (drawn) {
          const deck = find({ at: "deck" }, "progress").point, key = game.revision;
          const card = () => table.current?.querySelector<HTMLElement>(".reveal-fly");
          const toward = (node: HTMLElement, point: Point) => { const here = center(node.getBoundingClientRect()); return { transform: `translate(${point.x - here.x}px,${point.y - here.y}px) scale(${point.width / here.width})` }; };
          setReveal({ card: drawn, key });
          ready.current.push(() => { const node = card(); if (node && deck) node.animate([toward(node, deck), { transform: "none" }], { duration: LIFT_MS, easing: EASE }); });
          later(READ_MS, () => {
            if (seat !== sitting.current) return;
            ready.current.push(() => {
              const node = card(), slot = handSlot(table.current, "progress"), here = node && center(node.getBoundingClientRect());
              const time = here && slot ? flightDuration(Math.hypot(slot.point.x - here.x, slot.point.y - here.y)) : 0;
              if (node && slot) node.animate([{ transform: "none" }, toward(node, slot.point)], { duration: time, easing: EASE, fill: "forwards" });
              later(time, () => {
                if (seat !== sitting.current) return;
                setReveal(now => now?.key === key ? null : now);
                setHeld(now => ({ ...now, cards: without(now.cards, [drawn]), comingCards: Math.max(0, now.comingCards - 1), decks: merge(now.decks, { [game.me]: 1 }, -1) }));
                slot?.element.animate([{ scale: "1.1" }, { scale: "1" }], { duration: 160, easing: "ease-out" });
              });
            });
            setReveal(now => now?.key === key ? { ...now, leaving: true } : now);
            setHeld(now => ({ ...now, comingCards: now.comingCards + 1 }));
          });
        }
      }
      if (quiet) { const card = drawnCard(prev, game), key = game.revision; if (card) { setReveal({ card, key }); later(READ_MS + 500, () => setReveal(now => now?.key === key ? null : now)); } }
      if (moves.fresh.length) { setFresh(quiet ? [] : moves.fresh); later(900, () => setFresh([])); }
    } else if (prev !== game && prev.me !== game.me) { sitting.current++; ready.current = []; handSpots.current = {}; setHeld(nothing()); setReveal(null); }
  }, [game, table, layer, later]);
  useLayoutEffect(() => {
    // Remember where each stack sits: when the last card of a kind is spent, its stack is already gone.
    for (const card of [...RESOURCES, "progress"]) { const slot = handSlot(table.current, card); if (slot) handSpots.current[card] = slot.point; }
  });

  return { held, reveal, lit, fresh, roll, settling };
}
function add(a: Inventory, b: Inventory, sign: number) { const out = none(); for (const r of RESOURCES) out[r] = Math.max(0, a[r] + sign * b[r]); return out; }
function merge(a: Record<string, number>, b: Record<string, number>, sign: number) { const out = { ...a }; for (const id in b) out[id] = Math.max(0, (out[id] || 0) + sign * b[id]); return out; }
/** `cards` with one of each of `gone` taken out. */
export function without(cards: string[], gone: string[]) { const left = [...cards]; for (const card of gone) { const at = left.indexOf(card); if (at >= 0) left.splice(at, 1); } return left; }
