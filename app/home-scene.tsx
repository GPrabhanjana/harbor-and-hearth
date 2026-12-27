"use client";
import { useEffect, useRef, useState } from "react";

/** Tall and square windows get their own framing of the island. Matches the media query in title-screen.css. */
const TALL = "(max-width:600px),(max-aspect-ratio:1/1)";

/**
 * The boat and island behind the main menu. It is a finished render (see art/island.py), so visitors play a short
 * video instead of drawing a 3D scene. The still picture shows first, and stays if motion or data is limited.
 */
export function HomeScene() {
  const video = useRef<HTMLVideoElement>(null);
  const [shot, setShot] = useState<"wide" | "tall" | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const tall = matchMedia(TALL), calm = matchMedia("(prefers-reduced-motion:reduce)");
    const saving = !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    const choose = () => { setPlaying(false); setShot(calm.matches || saving ? null : tall.matches ? "tall" : "wide"); };
    // The page itself comes first: fetch the video once everything else has arrived.
    if (document.readyState === "complete") choose(); else addEventListener("load", choose, { once: true });
    tall.addEventListener("change", choose); calm.addEventListener("change", choose);
    return () => { removeEventListener("load", choose); tall.removeEventListener("change", choose); calm.removeEventListener("change", choose); };
  }, []);

  useEffect(() => {
    const node = video.current;
    if (!node) return;
    const sync = () => { if (document.hidden) node.pause(); else node.play().catch(() => { /* Blocked: the still picture stays. */ }); };
    node.muted = true; sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, [shot]);

  return <div className="title-world" aria-hidden="true">
    <picture><source media={TALL} srcSet="/home/island-tall.webp"/><img src="/home/island-wide.webp" alt="" fetchPriority="high"/></picture>
    {shot && <video key={shot} ref={video} className={playing ? "playing" : ""} src={`/home/island-${shot}.mp4`} muted loop playsInline preload="auto" disablePictureInPicture tabIndex={-1} onPlaying={() => setPlaying(true)}/>}
  </div>;
}
