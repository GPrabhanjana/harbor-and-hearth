"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { RESOURCES, type Inventory, type PublicState, type Resource } from "@/lib/game";
import { DICE_MS, FLIGHT_STAGGER_MS, MAX_CARDS_PER_FLIGHT, PLACE_MS, arriving, cardsLeaveAt, flightDuration, movesBetween, type Card, type Place } from "@/lib/motion";
import { cuesBetween } from "@/lib/sounds";
import { playSound } from "./table-sound";

const none = (): Inventory => ({ lumber: 0, brick: 0, grain: 0, wool: 0, ore: 0 });
const EASE = "cubic-bezier(.3,0,.1,1)";
type Point = { x: number; y: number; width: number };
const center = (rect: DOMRect): Point => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, width: rect.width });

/**
 * Every movement starts where the thing was and ends where it now belongs. Cards still travelling are
 * held back from the hand and the player counts, so the card that lands is the one that then appears.
 */
export function useTableMotion(game: PublicState, table: RefObject<HTMLElement | null>, layer: RefObject<HTMLDivElement | null>) {
  const previous = useRef(game), timers = useRef(new Set<ReturnType<typeof setTimeout>>()), handSpots = useRef<Record<string, Point>>({});
  const [held, setHeld] = useState<{ mine: Inventory; players: Record<string, number> }>({ mine: none(), players: {} });
  const [lit, setLit] = useState<string[]>([]), [fresh, setFresh] = useState<string[]>([]), [roll, setRoll] = useState(0), [settling, setSettling] = useState(false);

  const later = useCallback((ms: number, run: () => void) => {
    const timer = setTimeout(() => { timers.current.delete(timer); run(); }, ms);
    timers.current.add(timer);
  }, []);
  useEffect(() => { const pending = timers.current, stage = layer.current; return () => { pending.forEach(clearTimeout); pending.clear(); stage?.querySelectorAll(".flying").forEach(node => node.remove()); }; }, [layer]);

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
          const element = visible(place.at === "tile" ? `[data-tile="${place.id}"]` : place.at === "table" ? ".board-svg" : place.at === "deck" ? '[data-bank="progress"]' : place.at === "bank" ? `[data-bank="${card}"]` : mine ? `[data-hand="${card}"]` : `[data-player="${place.id}"]`)
            || (mine ? visible(".table-hand") : undefined);
          if (mine && !element?.matches("[data-hand]") && spots[card]) return { element, point: spots[card] };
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

        const mine = arriving(moves.flights, game.me), players: Record<string, number> = {};
        const flights = moves.flights.map(flight => ({ flight, from: find(flight.from, flight.card), to: find(flight.to, flight.card) })).filter(({ flight, from, to }) => {
          if (from.point && to.point) return true;
          if (flight.to.at === "player" && flight.to.id === game.me && flight.card in mine) mine[flight.card as Resource] -= flight.count;
          return false;
        });
        for (const { flight } of flights) if (flight.to.at === "player" && flight.card !== "progress") players[flight.to.id] = (players[flight.to.id] || 0) + flight.count;
        if (flights.length) {
          setHeld(now => ({ mine: add(now.mine, mine, 1), players: merge(now.players, players, 1) }));
          let order = 0;
          for (const { flight, from, to } of flights) {
            const shown = Math.min(flight.count, MAX_CARDS_PER_FLIGHT);
            for (let i = 0; i < shown; i++) {
              const share = i === shown - 1 ? flight.count - shown + 1 : 1;
              const toHand = flight.to.at === "player" && flight.to.id === game.me, fromHand = flight.from.at === "player" && flight.from.id === game.me;
              const landed = () => {
                if (flight.to.at !== "player" || flight.card === "progress") return;
                const id = flight.to.id, one = none(); if (toHand && flight.card !== "hidden") one[flight.card] = share;
                setHeld(now => ({ mine: add(now.mine, one, -1), players: merge(now.players, { [id]: share }, -1) }));
              };
              travel(flight.card, from.point!, { element: to.element, point: to.point! }, start + Math.min(order++ * FLIGHT_STAGGER_MS, 700), [fromHand ? 1 : .6, toHand || flight.to.at === "table" ? 1 : .5], landed);
            }
          }
        }
      }
      if (moves.fresh.length) { setFresh(quiet ? [] : moves.fresh); later(900, () => setFresh([])); }
    } else if (prev !== game && prev.me !== game.me) { setHeld({ mine: none(), players: {} }); }
    // Remember where each stack sits: when the last card of a kind is spent, its stack is already gone.
    for (const card of [...RESOURCES, "progress"]) { const node = visible(`[data-hand="${card}"]`); if (node) spots[card] = center(node.getBoundingClientRect()); }
  }, [game, table, layer, later]);

  return { held, lit, fresh, roll, settling };
}
function add(a: Inventory, b: Inventory, sign: number) { const out = none(); for (const r of RESOURCES) out[r] = Math.max(0, a[r] + sign * b[r]); return out; }
function merge(a: Record<string, number>, b: Record<string, number>, sign: number) { const out = { ...a }; for (const id in b) out[id] = Math.max(0, (out[id] || 0) + sign * b[id]); return out; }
