"use client";
import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_VOLUME, FIRST_GULL_S, GULLS, NEXT_GULL_S, NOTCH_MS, RANK, SEA, SOUNDS, TAKES, ratchet, soundFile, taps, type Sound } from "@/lib/sounds";

const STORE = "harbor-sound", WAKE_MS = 600, DRAG_PX = 10;
type Level = { volume: number; on: boolean };
const initial: Level = { volume: DEFAULT_VOLUME, on: true };
let level: Level | null = null, context: AudioContext | null = null, master: GainNode | null = null, touched = -Infinity;
const listeners = new Set<() => void>(), lastTake = new Map<Sound, number>();
let playing: { sound: Sound; source: AudioBufferSourceNode; gain: GainNode; until: number } | null = null;
const between = ([low, high]: readonly [number, number]) => low + Math.random() * (high - low);

function readLevel(): Level {
  if (level) return level;
  level = initial;
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || "null");
    if (saved && Number.isFinite(saved.volume)) level = { volume: Math.min(1, Math.max(0, saved.volume)), on: saved.on !== false };
  } catch { /* Storage is unavailable, so the usual level is used. */ }
  return level;
}
const audible = () => { const now = readLevel(); return now.on && now.volume > 0; };
function setLevel(next: Level) {
  level = next;
  try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* The choice then lasts until the page closes. */ }
  if (context && master) master.gain.setTargetAtTime(next.on ? next.volume : 0, context.currentTime, .015);
  listeners.forEach(run => run()); tide();
}
const subscribe = (run: () => void) => { listeners.add(run); return () => { listeners.delete(run); }; };

/** The player's own volume and on/off choice, remembered on this device. */
export function useSoundLevel() {
  const now = useSyncExternalStore(subscribe, readLevel, () => initial);
  return {
    ...now, audible: now.on && now.volume > 0,
    toggle: () => setLevel(now.on && now.volume > 0 ? { ...now, on: false } : { volume: now.volume || DEFAULT_VOLUME, on: true }),
    setVolume: (volume: number) => setLevel({ volume, on: volume > 0 }),
  };
}

// Recordings are fetched and unpacked once, before they are needed. A failed download is tried again next time.
const ready = new Map<string, AudioBuffer>(), loading = new Map<string, Promise<AudioBuffer | undefined>>();
function load(file: string) {
  const known = loading.get(file); if (known) return known;
  const task = (async () => {
    try {
      const response = await fetch(file); if (!response.ok) throw new Error(String(response.status));
      const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await response.arrayBuffer());
      ready.set(file, buffer); return buffer;
    } catch { loading.delete(file); return undefined; }
  })();
  loading.set(file, task); return task;
}

function open() {
  if (context || typeof AudioContext === "undefined") return;
  // Sit alongside the player's own music instead of stopping it, and obey a phone's silent switch.
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  try { if (session) session.type = "ambient"; context = new AudioContext({ latencyHint: "interactive" }); } catch { return; }
  master = context.createGain(); master.gain.value = audible() ? readLevel().volume : 0; master.connect(context.destination);
}
/** Browsers only allow sound after the player has touched the page, so this runs on each touch or key. */
function wake() {
  touched = performance.now(); open();
  if (context && context.state !== "running") void context.resume().then(tide, () => undefined);
  tide();
}

/** Every button gives the same soft fingertip tap, unless it sets off a sound of its own. Sliders tick from notch to notch. Clicking anything else is silent. */
export function useSounds() {
  useEffect(() => {
    let from = { x: 0, y: 0 }, answered = false, ticks: ReturnType<typeof setTimeout>[] = [], ticked = 0;
    const sliderAt = new WeakMap<HTMLInputElement, number>();
    const slider = (target: EventTarget | null) => target instanceof HTMLInputElement && target.type === "range" ? target : null;
    const hold = (event: Event) => { const input = slider(event.target); if (input) sliderAt.set(input, Number(input.value)); };
    const slide = (event: Event) => {
      const input = slider(event.target); if (!input) return;
      touched = performance.now();
      const to = Number(input.value), was = sliderAt.get(input) ?? to; sliderAt.set(input, to);
      ticks.forEach(clearTimeout);
      // A fast drag reports several moves at once. Ticks keep their distance, or they would blur into one.
      const wait = Math.max(0, ticked + NOTCH_MS - touched);
      ticks = ratchet(was, to, { min: Number(input.min), max: Number(input.max), step: Number(input.step) }).map(tick => setTimeout(() => { ticked = performance.now(); playSound("tick", tick.rate); }, wait + tick.at));
    };
    const down = (event: PointerEvent) => {
      from = { x: event.clientX, y: event.clientY }; answered = false; hold(event);
      const target = event.target as Element | null;
      // A mouse press is answered at once. A finger may be starting a scroll, and the map a drag, so those wait for the click.
      if (event.pointerType !== "mouse" || event.button !== 0 || target?.closest?.(".board-svg,[data-sound-toggle]")) return;
      wake(); answered = true;
      if (taps(target)) playSound("press");
    };
    const click = (event: MouseEvent) => {
      wake();
      const target = event.target as Element | null, done = answered && event.detail > 0; answered = false;
      // Moving the map is not a click. Key presses have no position.
      const dragged = event.detail > 0 && Math.hypot(event.clientX - from.x, event.clientY - from.y) > DRAG_PX;
      if (!event.isTrusted || done || dragged || !taps(target)) return;
      // Waiting a moment lets the speaker button take effect first.
      setTimeout(() => playSound("press"), 0);
    };
    const fetchAll = () => { if (audible()) for (const sound of SOUNDS) for (let take = 0; take < TAKES[sound]; take++) void load(soundFile(sound, take)); };
    const quiet = { capture: true, passive: true };
    addEventListener("pointerdown", down, quiet); addEventListener("pointerup", wake, quiet); addEventListener("keydown", wake, quiet); addEventListener("click", click, quiet); addEventListener("focusin", hold, quiet); addEventListener("input", slide, quiet);
    if (document.readyState === "complete") fetchAll(); else addEventListener("load", fetchAll, { once: true });
    const stop = subscribe(fetchAll);
    return () => { removeEventListener("pointerdown", down, quiet); removeEventListener("pointerup", wake, quiet); removeEventListener("keydown", wake, quiet); removeEventListener("click", click, quiet); removeEventListener("focusin", hold, quiet); removeEventListener("input", slide, quiet); ticks.forEach(clearTimeout); removeEventListener("load", fetchAll); stop(); };
  }, []);
}

export function playSound(sound: Sound, rate = 1) {
  const now = performance.now();
  if (!audible() || !context || !master) return;
  // Without a recent touch a sleeping device would save the sound up and play it late.
  if (context.state !== "running" && now - touched > WAKE_MS) return;
  if (playing && now < playing.until && RANK[playing.sound] > RANK[sound]) return;
  const count = TAKES[sound], last = lastTake.get(sound) ?? -1;
  const take = count < 2 ? 0 : last < 0 ? Math.floor(Math.random() * count) : (last + 1 + Math.floor(Math.random() * (count - 1))) % count;
  const buffer = ready.get(soundFile(sound, take));
  // A sound that is still arriving is skipped: late is worse than silent.
  if (!buffer) { void load(soundFile(sound, take)); return; }
  lastTake.set(sound, take);
  if (playing) { playing.gain.gain.setTargetAtTime(0, context.currentTime, .012); playing.source.stop(context.currentTime + .08); }
  const source = context.createBufferSource(), gain = context.createGain();
  source.buffer = buffer;
  if (count > 1) { source.playbackRate.value = rate * (.97 + Math.random() * .06); gain.gain.value = .85 + Math.random() * .15; }
  source.connect(gain).connect(master); source.start();
  playing = { sound, source, gain, until: now + buffer.duration * 1000 };
  source.onended = () => { source.disconnect(); gain.disconnect(); if (playing?.source === source) playing = null; };
}

let ashore = false, sea: { source: AudioBufferSourceNode; gain: GainNode } | null = null, gull: ReturnType<typeof setTimeout> | undefined, lastGull = -1;
/** Starts or stops the sea to match the page: only on the home page, in view, with sound on. */
function tide() {
  const wanted = ashore && !document.hidden && audible() && context?.state === "running";
  if (!wanted || !context || !master) {
    clearTimeout(gull); gull = undefined;
    if (sea && context) {
      const { source, gain } = sea, now = context.currentTime; sea = null;
      gain.gain.cancelScheduledValues(now); gain.gain.setTargetAtTime(0, now, .35); source.stop(now + 2);
    }
    return;
  }
  if (sea) return;
  const buffer = ready.get(SEA.file);
  if (!buffer) { void load(SEA.file).then(found => { if (found) tide(); }); return; }
  const source = context.createBufferSource(), gain = context.createGain(), now = context.currentTime;
  source.buffer = buffer; source.loop = true; source.loopStart = SEA.loopStart; source.loopEnd = SEA.loopEnd;
  gain.gain.setValueAtTime(0, now); gain.gain.linearRampToValueAtTime(1, now + 3);
  source.connect(gain).connect(master); source.start(now, SEA.loopStart);
  source.onended = () => { source.disconnect(); gain.disconnect(); };
  sea = { source, gain };
  gull = setTimeout(callGull, between(FIRST_GULL_S) * 1000);
}
/** One far-off call from somewhere to either side, then a long, uneven wait. */
function callGull() {
  gull = setTimeout(callGull, between(NEXT_GULL_S) * 1000);
  lastGull = (lastGull + 1 + Math.floor(Math.random() * (GULLS.length - 1))) % GULLS.length;
  const shore = sea;
  void load(GULLS[lastGull]).then(buffer => {
    if (!buffer || !shore || sea !== shore || !context) return;
    const source = context.createBufferSource(), side = context.createStereoPanner(), gain = context.createGain();
    source.buffer = buffer; side.pan.value = Math.random() * 1.2 - .6; gain.gain.value = .6 + Math.random() * .4;
    // Joined to the sea, so both fade together.
    source.connect(side).connect(gain).connect(shore.gain); source.start();
    source.onended = () => { source.disconnect(); side.disconnect(); gain.disconnect(); };
  });
}
export function useSeaside() {
  useEffect(() => {
    ashore = true;
    const saving = !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    // Some browsers let a site the player often visits make sound at once. Elsewhere the first tap starts the sea.
    const prepare = () => { if (audible() && !saving) void load(SEA.file); open(); if (context) context.onstatechange = tide; tide(); };
    if (document.readyState === "complete") prepare(); else addEventListener("load", prepare, { once: true });
    document.addEventListener("visibilitychange", tide);
    return () => { ashore = false; removeEventListener("load", prepare); document.removeEventListener("visibilitychange", tide); tide(); };
  }, []);
}
