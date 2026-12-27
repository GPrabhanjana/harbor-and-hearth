"use client";
import { useEffect, useRef, useState } from "react";
import type { PublicState } from "@/lib/game";

export const PROGRESS_CARDS: Record<string, { name: string; text: string }> = {
  knight: { name: "Knight", text: "Move the raider and take a card" },
  road_building: { name: "Road building", text: "Place two roads for free" },
  plenty: { name: "Year of plenty", text: "Take any two cards from the bank" },
  monopoly: { name: "Monopoly", text: "Take one resource from everyone" },
  victory: { name: "Victory point", text: "Worth 1 point" },
};

/** One picture per card, so it reads at hand size without its name. */
export function ProgressArt({ card }: { card: string }) {
  return <svg className="progress-art" viewBox="0 0 48 48" aria-hidden="true" strokeLinejoin="round" strokeLinecap="round">{
    card === "knight" ? <>
      <path d="M25 9c2-7 10-8 15-4-4 1-6 4-7 8" fill="#e8503a" stroke="#4a1710" strokeWidth="2"/>
      <path d="M9 25C9 14 16 8 25 8s15 7 15 17v14l-9 5H18l-9-5Z" fill="#dfe6ee" stroke="#2c3644" strokeWidth="2.5"/>
      <path d="M25 8c9 0 15 7 15 17v14l-9 5h-6Z" fill="#aab6c4"/>
      <path d="M13 24h23l-3 6h-6v12h-5V30h-6Z" fill="#2c3644"/>
      <path d="M13 24c2-8 6-12 12-13" fill="none" stroke="#fff" strokeWidth="2"/>
    </> : card === "road_building" ? <>
      <path d="M19 5h10l13 38H6Z" fill="#c98a4b" stroke="#4a2a10" strokeWidth="2.5"/>
      <path d="M17.500 11h13M15.500 18h17M13 26h22M10.500 34.500h27" stroke="#4a2a10" strokeWidth="2.2"/>
      <path d="m20 7-10 34" stroke="#f0c48c" strokeWidth="2"/>
      <circle cx="37" cy="13" r="9" fill="#4fae3a" stroke="#fff" strokeWidth="2"/><path d="M37 8.500v9M32.500 13h9" stroke="#fff" strokeWidth="3"/>
    </> : card === "plenty" ? <>
      <path d="M16 21V7m0 5-5-4m5 8 5-4M24 21V4m0 5-5-4m5 8 5-4M33 21V8m0 5-5-4m5 8 5-4" fill="none" stroke="#ffd95e" strokeWidth="3.5"/>
      <circle cx="12" cy="22" r="6" fill="#e8503a" stroke="#4a1710" strokeWidth="2"/><circle cx="37" cy="22" r="6" fill="#9ed04a" stroke="#33500f" strokeWidth="2"/><circle cx="24" cy="21" r="6.500" fill="#f39a3a" stroke="#6a3408" strokeWidth="2"/>
      <path d="M5 24h38l-5 19H10Z" fill="#b5763a" stroke="#4a2a10" strokeWidth="2.5"/>
      <path d="M8 31h32M9.500 37h29M17 25l2 17M31 25l-2 17" stroke="#4a2a10" strokeWidth="1.8"/>
    </> : card === "monopoly" ? <>
      <path d="M24 3v13m-5-5 5 6 5-6M5 10l9 8m-6-1 7 2-1-7M43 10l-9 8m6-1-7 2 1-7" fill="none" stroke="#fff" strokeWidth="3"/>
      <path d="M7 31c0-6 3-9 8-9h18c5 0 8 3 8 9Z" fill="#a5652f" stroke="#3d210d" strokeWidth="2.5"/>
      <path d="M11 29c2-6 24-6 26 0Z" fill="#ffd95e"/>
      <path d="M6 30h36v14H6Z" fill="#8a5429" stroke="#3d210d" strokeWidth="2.5"/>
      <path d="M13 30v14M35 30v14" stroke="#ffc83d" strokeWidth="3"/><rect x="20" y="28" width="8" height="9" rx="2" fill="#ffc83d" stroke="#3d210d" strokeWidth="2"/>
    </> : <>
      <path d="M13 10H5c0 9 4 13 10 14M35 10h8c0 9-4 13-10 14" fill="none" stroke="#8a5205" strokeWidth="4"/>
      <path d="M12 5h24v12c0 9-5 14-12 14S12 26 12 17Z" fill="#ffd95e" stroke="#6a3f05" strokeWidth="2.5"/>
      <path d="M22 31h4v6h7v6H15v-6h7Z" fill="#f0ae22" stroke="#6a3f05" strokeWidth="2.5"/>
      <path d="m24 9 2.200 4.500 5 .7-3.600 3.500.9 4.900L24 20.300l-4.500 2.300.9-4.900-3.600-3.500 5-.7Z" fill="#fff"/>
    </>}</svg>;
}

export function ProgressFace({ card, small = false }: { card: string; small?: boolean }) {
  return <span className={`progress-face face-${card} ${small ? "small" : ""}`}><ProgressArt card={card}/><b>{PROGRESS_CARDS[card].name}</b></span>;
}

const held = (game: PublicState) => { const me = game.players.find(p => p.id === game.me)!; return [...me.devCards, ...Array(me.victoryCards).fill("victory")] as string[]; };
/** The card this viewer has just drawn, if any: the one kind they hold more of than a moment ago. */
export function drawnCard(prev: PublicState, next: PublicState) {
  if (prev.me !== next.me || prev.createdAt !== next.createdAt || next.devDeck.length >= prev.devDeck.length) return null;
  const before = held(prev), after = held(next);
  return Object.keys(PROGRESS_CARDS).find(kind => after.filter(c => c === kind).length > before.filter(c => c === kind).length) || null;
}

export const REVEAL_MS = 2600;
/** Turns the new card over in front of its owner, then gets out of the way. Nothing waits for it. */
export function CardReveal({ game }: { game: PublicState }) {
  const previous = useRef(game), [shown, setShown] = useState<{ card: string; key: number } | null>(null);
  useEffect(() => {
    const card = drawnCard(previous.current, game); previous.current = game;
    if (card) setShown({ card, key: game.revision });
  }, [game]);
  useEffect(() => { if (!shown) return; const timer = setTimeout(() => setShown(null), REVEAL_MS); return () => clearTimeout(timer); }, [shown]);
  return <div className="card-reveal" role="status">{shown && <div className="reveal-card" key={shown.key}>
    <span className="reveal-turn"><span className="reveal-back" aria-hidden="true"/><ProgressFace card={shown.card}/></span>
    <small>{PROGRESS_CARDS[shown.card].text}{shown.card === "victory" ? ". Counted in your score" : ". Ready next turn"}</small>
  </div>}</div>;
}
