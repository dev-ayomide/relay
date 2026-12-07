"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/cn";
import type { Scene } from "@/lib/mock-data";
import { VIDEO } from "@/lib/mock-data";

/** Plays through the scenes on a loop. Returns { t, scene, playing, setPlaying, seek }. */
export function usePlayback(duration = VIDEO.duration, scenes: Scene[] = VIDEO.scenes, autoplay = true) {
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(autoplay);
  useEffect(() => {
    if (!playing) return;
    const iv = setInterval(() => setT((x) => (x + 0.1 >= duration ? 0 : x + 0.1)), 100);
    return () => clearInterval(iv);
  }, [playing, duration]);
  const si = Math.min(scenes.length - 1, Math.floor((t / duration) * scenes.length));
  return { t, scene: scenes[si], si, playing, setPlaying, seek: setT, duration };
}

/**
 * A stand‑in for a generated clip: layered blurred colour fields that drift,
 * a soft desk‑light vignette, and the caption for the current beat.
 */
export function FakeFrame({ scene, si, className, captions = true, small, captionPos = "center" }: { scene: Scene; si: number; className?: string; captions?: boolean; small?: boolean; captionPos?: "center" | "low" }) {
  const [a, b, c] = scene.bg;
  return (
    <div className={cn("relative overflow-hidden", className)} style={{ background: a }}>
      <AnimatePresence initial={false}>
        <motion.div key={si} className="absolute inset-0" initial={{ opacity: 0, scale: 1.08 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.7 }}>
          <div className="absolute inset-0" style={{ background: a }} />
          <div className="animate-blob absolute -top-1/4 -left-1/4 h-[90%] w-[90%] rounded-full opacity-90 blur-2xl" style={{ background: b }} />
          <div className="animate-blob absolute -right-1/4 -bottom-1/4 h-[80%] w-[80%] rounded-full opacity-80 blur-2xl [animation-delay:-3s]" style={{ background: c }} />
          {/* "desk" horizon + device silhouette so it reads as footage, not a gradient */}
          <div className="absolute inset-x-0 bottom-0 h-[34%] bg-gradient-to-t from-black/45 to-transparent" />
          <div className="absolute bottom-[18%] left-1/2 h-[16%] w-[42%] -translate-x-1/2 rounded-[10%] bg-black/30 ring-1 ring-white/20 backdrop-blur-sm" />
          <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_50%_10%,transparent_40%,rgba(0,0,0,0.35))]" />
        </motion.div>
      </AnimatePresence>
      {captions && (
        <div className={cn("absolute inset-x-0 flex justify-center px-[8%]", captionPos === "center" ? "top-[38%]" : "bottom-[30%]")}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={si}
              initial={{ y: 8, opacity: 0, filter: "blur(4px)" }}
              animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
              exit={{ y: -6, opacity: 0, filter: "blur(4px)" }}
              transition={{ duration: 0.35 }}
              className={cn("text-center leading-[1.1] font-semibold tracking-tight text-white [text-shadow:0_2px_12px_rgba(0,0,0,0.35)]", small ? "text-[9px]" : "text-[clamp(13px,2.4cqw+6px,22px)]")}
            >
              {scene.caption}
            </motion.div>
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

export function fmt(t: number) {
  const s = Math.floor(t);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
