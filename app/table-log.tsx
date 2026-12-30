"use client";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, Eye } from "lucide-react";
import type { PublicState } from "@/lib/game";

/** What happened and what was said. Stays on the newest line until the reader scrolls up, and offers a way back. */
export function TableLog({ game }: { game: PublicState }) {
  const box = useRef<HTMLDivElement>(null), lines = useRef<HTMLDivElement>(null), follow = useRef(true), newest = useRef<string | undefined>(undefined);
  const last = useRef({ top: 0, content: 0, height: 0 }), [unseen, setUnseen] = useState(0);
  const note = (el: HTMLDivElement) => { last.current = { top: el.scrollTop, content: el.scrollHeight, height: el.clientHeight }; };
  const toEnd = useCallback(() => { const el = box.current; if (!el) return; follow.current = true; el.scrollTop = el.scrollHeight; note(el); setUnseen(0); }, []);

  useLayoutEffect(() => {
    const at = game.log.findIndex(item => item.id === newest.current), added = game.log.slice(at + 1);
    newest.current = game.log.at(-1)?.id;
    if (follow.current || added.some(item => item.kind === "chat" && item.playerId === game.me)) toEnd();
    else setUnseen(count => count + added.length);
  }, [game.log.at(-1)?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    // The space changes too: a taller player list, a resized window, the sheet opening on a phone.
    const watcher = new ResizeObserver(() => { if (follow.current) toEnd(); });
    watcher.observe(box.current!); watcher.observe(lines.current!);
    return () => watcher.disconnect();
  }, [toEnd]);

  const scrolled = (el: HTMLDivElement) => {
    const before = last.current;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 30) { follow.current = true; setUnseen(0); }
    // Only a reader moves up while nothing changes size. New lines and layout changes also cause scroll events.
    else if (el.scrollTop < before.top - 1 && el.scrollHeight === before.content && el.clientHeight === before.height) follow.current = false;
    note(el);
  };
  return <div className="table-log-area">
    <div className="table-log" ref={box} onScroll={event => scrolled(event.currentTarget)}><div ref={lines}>{game.log.map(item => {
      const player = game.players.find(p => p.id === item.playerId);
      return <div key={item.id} className={item.kind === "chat" ? "message" : "game-event"} style={{ "--player": player?.color } as React.CSSProperties}>
        {item.kind === "chat" && <b>{player?.name || <><Eye aria-label="Watching"/> {item.name}</>}</b>}<span>{item.text}</span>
      </div>;
    })}</div></div>
    {unseen > 0 && <button type="button" className="log-newest" onClick={toEnd}><ArrowDown/>{unseen} new</button>}
  </div>;
}
