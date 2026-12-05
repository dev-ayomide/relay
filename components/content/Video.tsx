"use client";

import { useRef } from "react";
import { motion } from "motion/react";
import { Heart, MessageCircle, Share2, Bookmark, Music2, Play, Pause, Download, RefreshCw, Wand2, Maximize2 } from "lucide-react";
import { useLightbox } from "./Lightbox";
import { cn } from "@/lib/cn";
import { VIDEO } from "@/lib/mock-data";
import { PlatformIcon, ToolMark, type Platform } from "@/components/icons/brands";
import { FakeFrame, usePlayback, fmt } from "./FakeVideo";

function Meta() {
  return (
    <div className="flex items-center gap-2 text-[11.5px] text-muted">
      <ToolMark tool="veo" size={16} /> {VIDEO.model} · 1080×1920 · 0:20
    </div>
  );
}

/** Opens the full-screen player. */
function Expand({ className }: { className?: string }) {
  const lb = useLightbox();
  return (
    <button onClick={() => lb.open({ kind: "generated" })} className={cn("absolute z-10 grid size-7 place-items-center rounded-full bg-black/35 text-white backdrop-blur transition-colors hover:bg-black/55", className ?? "top-2 right-2")} aria-label="Watch full screen">
      <Maximize2 className="size-3.5" />
    </button>
  );
}

function Actions() {
  const b = "flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] ring-1 ring-line hover:bg-surface";
  return (
    <div className="flex flex-wrap gap-1.5">
      <button className={b}><Wand2 className="size-3.5" />Edit with prompt</button>
      <button className={b}><RefreshCw className="size-3.5" />Regenerate</button>
      <button className={b}><Download className="size-3.5" />Download</button>
    </div>
  );
}

/* A — phone frame with a native-feeling overlay */
export function VideoPhone() {
  const pb = usePlayback();
  return (
    <div className="flex gap-4">
      <div className="relative w-[210px] shrink-0 rounded-[30px] bg-ink p-[7px] shadow-float">
        <div className="relative overflow-hidden rounded-[24px] [container-type:inline-size]">
          <FakeFrame scene={pb.scene} si={pb.si} className="aspect-[9/16]" />
          <div className="absolute top-2 left-1/2 h-4 w-16 -translate-x-1/2 rounded-full bg-black" />
          <div className="absolute top-8 inset-x-0 flex justify-center gap-3 text-[10.5px] font-semibold text-white/70"><span>Following</span><span className="text-white">For You</span></div>
          <div className="absolute right-2 bottom-16 flex flex-col items-center gap-3 text-white">
            <span className="grid size-7 place-items-center rounded-full bg-white text-[11px] font-bold" style={{ color: "#FF6B3D" }}>T</span>
            {[Heart, MessageCircle, Bookmark, Share2].map((I, i) => (
              <span key={i} className="flex flex-col items-center"><I className="size-5 drop-shadow" /><span className="text-[8.5px]">{["24k", "312", "1.1k", "98"][i]}</span></span>
            ))}
          </div>
          <div className="absolute bottom-3 left-3 right-12 text-white">
            <div className="text-[11px] font-semibold">@tempoapp</div>
            <div className="text-[10px] leading-tight opacity-90">I timed my “productive” day 😬 #deepwork</div>
            <div className="mt-1 flex items-center gap-1 text-[9.5px] opacity-80"><Music2 className="size-2.5" />original sound · Tempo</div>
          </div>
          <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/25"><div className="h-full bg-white" style={{ width: `${(pb.t / pb.duration) * 100}%` }} /></div>
          <button onClick={() => pb.setPlaying(!pb.playing)} className="absolute inset-0" aria-label="Play or pause" />
          <Expand className="top-8 right-2" />
        </div>
      </div>
      <div className="flex min-w-0 flex-col justify-between py-1">
        <div>
          <div className="text-[15px] font-semibold tracking-tight">{VIDEO.title}</div>
          <Meta />
          <div className="mt-3 space-y-1.5">
            {VIDEO.scenes.map((s, i) => (
              <button key={i} onClick={() => pb.seek((i / VIDEO.scenes.length) * pb.duration + 0.05)} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[12px] transition-colors", i === pb.si ? "bg-surface-2 text-ink" : "text-muted hover:bg-surface")}>
                <span className="font-mono text-[10.5px] text-faint">{s.sub.split(" ")[0]}</span>
                <span className="truncate">{s.caption}</span>
              </button>
            ))}
          </div>
        </div>
        <Actions />
      </div>
    </div>
  );
}

/* B — filmstrip + scrubber, an editor feel */
export function VideoFilmstrip() {
  const pb = usePlayback();
  const bar = useRef<HTMLDivElement>(null);
  const scrub = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    pb.seek(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * pb.duration);
  };
  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <div className="flex gap-3 bg-surface p-3">
        <div className="relative w-[150px] shrink-0 overflow-hidden rounded-xl [container-type:inline-size]">
          <FakeFrame scene={pb.scene} si={pb.si} className="aspect-[9/16]" />
          <Expand />
        </div>
        <div className="flex min-w-0 flex-col">
          <div className="text-[14px] font-semibold tracking-tight">{VIDEO.title}</div>
          <Meta />
          <div className="mt-auto rounded-xl bg-white p-2.5 text-[12px] text-ink-2 ring-1 ring-line">
            <div className="mb-1 font-mono text-[10px] text-faint uppercase">Voiceover · beat {pb.si + 1}</div>
            “{pb.scene.caption}”
          </div>
        </div>
      </div>
      <div className="p-3">
        <div className="mb-2 flex items-center gap-2">
          <button onClick={() => pb.setPlaying(!pb.playing)} className="grid size-7 place-items-center rounded-full bg-ink text-white">
            {pb.playing ? <Pause className="size-3.5 fill-current" /> : <Play className="size-3.5 fill-current" />}
          </button>
          <span className="font-mono text-[11px] text-muted tabular-nums">{fmt(pb.t)} / {fmt(pb.duration)}</span>
        </div>
        <div
          ref={bar}
          className="relative flex h-14 cursor-ew-resize gap-0.5 overflow-hidden rounded-lg"
          onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); scrub(e.clientX); }}
          onPointerMove={(e) => e.buttons && scrub(e.clientX)}
        >
          {VIDEO.scenes.flatMap((s, i) =>
            [0, 1, 2].map((k) => <div key={`${i}-${k}`} className="h-full flex-1" style={{ background: `linear-gradient(${120 + k * 30}deg, ${s.bg[1]}, ${s.bg[2]})`, opacity: 0.75 + k * 0.08 }} />),
          )}
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.2)]" style={{ left: `${(pb.t / pb.duration) * 100}%` }}>
            <span className="absolute -top-0.5 left-1/2 size-2.5 -translate-x-1/2 rounded-full bg-white shadow" />
          </div>
        </div>
        <div className="mt-1.5 flex">
          {VIDEO.scenes.map((s, i) => <div key={i} className="flex-1 truncate text-[10.5px] text-faint">{s.sub}</div>)}
        </div>
        <div className="mt-3"><Actions /></div>
      </div>
    </div>
  );
}

/* C — the same cut in every platform's shape, playing in sync */
export function VideoCrops() {
  const pb = usePlayback();
  const crops: { p: Platform; ar: string; label: string; w: number }[] = [
    { p: "tiktok", ar: "9/16", label: "9:16", w: 130 },
    { p: "instagram", ar: "4/5", label: "4:5", w: 150 },
    { p: "facebook", ar: "1/1", label: "1:1", w: 150 },
  ];
  return (
    <div>
      <div className="flex items-end gap-3">
        {crops.map((c, i) => (
          <motion.div key={c.p} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }} style={{ width: c.w }} className="shrink-0">
            <div className="relative overflow-hidden rounded-xl ring-1 ring-black/5 [container-type:inline-size]" style={{ aspectRatio: c.ar }}>
              <FakeFrame scene={pb.scene} si={pb.si} className="absolute inset-0" />
              <div className="absolute inset-x-0 bottom-0 h-0.5 bg-white/25"><div className="h-full bg-white" style={{ width: `${(pb.t / pb.duration) * 100}%` }} /></div>
              {i === 0 && <Expand />}
            </div>
            <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px]">
              <PlatformIcon platform={c.p} size={11} />
              <span className="font-medium">{c.label}</span>
              <span className="text-faint">· {c.p === "tiktok" ? "Reel" : c.p === "instagram" ? "Feed" : "Feed"}</span>
            </div>
          </motion.div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between">
        <Meta />
        <button onClick={() => pb.setPlaying(!pb.playing)} className="flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] ring-1 ring-line hover:bg-surface">
          {pb.playing ? <Pause className="size-3" /> : <Play className="size-3" />}{fmt(pb.t)}
        </button>
      </div>
    </div>
  );
}

export const VIDEO_VARIANTS = [VideoPhone, VideoFilmstrip, VideoCrops];
