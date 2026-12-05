"use client";

import { Gauge, Loader2, Maximize2, Send, AlertCircle } from "lucide-react";
import type { RenderedVideo } from "@/lib/agent/schemas";
import { useRender } from "@/lib/client/use-render";
import { useStore } from "@/lib/store";
import { useLightbox } from "./Lightbox";

const clock = (s: number) => `0:${String(Math.round(s)).padStart(2, "0")}`;

/** A video Relay made: plays inline, opens full screen, and offers the next steps. */
export function RenderCard({ video }: { video: RenderedVideo }) {
  const r = useRender(video.jobId);
  const lb = useLightbox();
  const { send, chat } = useStore();
  const ready = r.status === "done" && !!r.url;

  return (
    <div className="flex gap-3 overflow-hidden rounded-2xl bg-white p-2.5 ring-1 ring-line">
      <button
        onClick={() => ready && lb.open({ kind: "render", video })}
        disabled={!ready}
        className="group relative aspect-[9/16] w-[132px] shrink-0 overflow-hidden rounded-xl bg-ink"
        aria-label={`Watch “${video.title}” full screen`}
      >
        {ready ? (
          <>
            <video src={r.url} muted loop autoPlay playsInline onError={r.refresh} className="size-full object-cover" />
            <span className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-black/40 text-white opacity-0 backdrop-blur transition-opacity group-hover:opacity-100"><Maximize2 className="size-3" /></span>
          </>
        ) : r.status === "error" ? (
          <span className="grid size-full place-items-center p-3 text-center text-[11px] text-white/80"><AlertCircle className="mb-1 size-4" />{r.error}</span>
        ) : (
          <span className="grid size-full place-items-center text-[11px] text-white/80">
            <span className="flex flex-col items-center gap-1.5"><Loader2 className="size-4 animate-spin" />{r.status === "loading" ? "Loading…" : `Rendering ${r.progress}%`}</span>
          </span>
        )}
      </button>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="text-[14px] leading-snug font-medium">{video.title}</div>
        <p className="mt-1 line-clamp-4 text-[12.5px] leading-snug text-ink-2">{video.caption}</p>
        <div className="mt-2 text-[11px] text-faint">{clock(video.seconds)} · 9:16 · Muse Image + LTX‑2.5</div>
        <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
          <button onClick={() => send(`Review the video "${video.title}"`)} disabled={!ready || chat.busy} className="flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] ring-1 ring-line transition-colors hover:bg-surface disabled:opacity-40">
            <Gauge className="size-3.5" />Review it
          </button>
          <button onClick={() => send(`Post the video "${video.title}" to Facebook, privately`)} disabled={!ready || chat.busy} className="flex h-7 items-center gap-1.5 rounded-full bg-ink px-2.5 text-[12px] font-medium text-white disabled:opacity-40">
            <Send className="size-3.5" />Post it
          </button>
        </div>
      </div>
    </div>
  );
}
