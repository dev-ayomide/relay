"use client";

import { Heart, MessageCircle, Share2, Bookmark, Music2, Download, RefreshCw, Wand2, Maximize2 } from "lucide-react";
import { useLightbox } from "./Lightbox";
import { cn } from "@/lib/cn";
import { VIDEO } from "@/lib/mock-data";
import { ToolMark } from "@/components/icons/brands";
import { FakeFrame, usePlayback } from "./FakeVideo";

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

