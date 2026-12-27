"use client";
import { useEffect, useRef, useState } from "react";

/** The wave pattern repeats every 180 by 130 pixels, with two waves in each. Positions match .sea-waves in table.css. */
const TILE = { width: 180, height: 130 }, WAVES = [{ x: 22, y: 26 }, { x: 108, y: 92 }], WAVE_WIDTH = 36;
const FIRST_LEAP_S = [6, 12], NEXT_LEAP_S = [14, 32], LEAP_MS = 1500;
const between = ([from, to]: number[]) => (from + Math.random() * (to - from)) * 1000;

/** Moving water, and now and then a very small dolphin that flips from one end of a wave to the other. */
export function SeaWaves() {
  const root = useRef<HTMLDivElement>(null), [leap, setLeap] = useState<{ x: number; y: number; back: boolean; id: number } | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, clear: ReturnType<typeof setTimeout>, id = 0;
    const next = (wait: number[]) => { timer = setTimeout(() => { jump(); next(NEXT_LEAP_S); }, between(wait)); };
    const jump = () => {
      const sea = root.current, table = sea?.parentElement;
      if (!sea || !table || document.hidden || matchMedia("(prefers-reduced-motion:reduce)").matches) return;
      const from = sea.getBoundingClientRect(), view = table.getBoundingClientRect();
      // Only open water: away from land, boats, buttons and the edge of the sea.
      const taken = [...document.querySelectorAll(".shallows polygon,.harbor-marker,.board-tools,.table-tools,.table-offer,.dice-tray,.turn-ribbon")].map(node => node.getBoundingClientRect());
      const free: { x: number; y: number }[] = [];
      for (let row = 0; row * TILE.height < from.height; row++) for (let column = 0; column * TILE.width < from.width; column++) for (const wave of WAVES) {
        const x = column * TILE.width + wave.x, y = row * TILE.height + wave.y, left = from.left + x - 12, right = left + WAVE_WIDTH + 24, top = from.top + y - 34, bottom = from.top + y + 10;
        if (left > view.left && right < view.right && top > view.top && bottom < view.bottom && !taken.some(r => r.right > left && r.left < right && r.bottom > top && r.top < bottom)) free.push({ x, y });
      }
      if (!free.length) return;
      setLeap({ ...free[Math.floor(Math.random() * free.length)], back: Math.random() < .5, id: ++id });
      clear = setTimeout(() => setLeap(null), LEAP_MS + 300);
    };
    next(FIRST_LEAP_S);
    return () => { clearTimeout(timer); clearTimeout(clear); };
  }, []);
  return <div className="sea-waves" ref={root} aria-hidden="true">{leap && <div key={leap.id} className={"dolphin" + (leap.back ? " back" : "")} style={{ left: leap.x, top: leap.y }}>
    <i className="splash"/><i className="splash out"/>
    <div className="dolphin-air"><div className="dolphin-along"><div className="dolphin-up"><svg viewBox="0 0 40 22"><path className="dolphin-body" d="M39 13.500C35.500 12.800 34.500 8 28 5.800 25.600 5 23.400 4.700 21.300 4.700L17.500.8C17 3 16.300 4.300 15.300 5.600 11.500 7.200 8 10.300 5.300 13.200L.6 12.500C1.800 14.500 2.700 15.300 4.200 16 3.800 17.600 4 19 4.800 21 6 18.800 7.300 17.700 9 16.900 14 17.800 19 17.600 23.500 16.400L21.800 20.600C25 19.700 27.300 17.900 28.600 15.300 32.500 15.200 36.500 15.200 39 13.500Z"/><path className="dolphin-belly" d="M38 13.800C33 14.300 28 13 23 14.200 18 15.500 13 15.900 9.500 15.900 14 17.800 19 17.600 23.500 16.400 28 15.200 35.500 15.600 38 13.800Z"/><circle cx="31.500" cy="10" r=".9"/></svg></div></div></div>
  </div>}</div>;
}
