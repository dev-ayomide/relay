"use client";

import { Player } from "@remotion/player";
import { AlertCircle, Loader2 } from "lucide-react";
import { Reel } from "@/components/reel/Reel";
import { cn } from "@/lib/cn";
import type { RenderState } from "@/lib/client/use-render";
import { FPS, HEIGHT, timeline, WIDTH } from "@relay/shared/story";

/**
 * A Relay video wherever it's shown: the MP4 once it exists, otherwise the live Remotion Player
 * (same composition, so it looks identical) with a quiet note while the MP4 finishes.
 * `full` shows player controls and sound; thumbnails are muted and loop.
 */
export function ReelMedia({ r, full, className, note = true }: { r: RenderState & { refresh: () => void }; full?: boolean; className?: string; note?: boolean }) {
  const box = cn("relative size-full overflow-hidden bg-ink", className);
  if (r.url) {
    return (
      <div className={box}>
        <video src={r.url} autoPlay loop playsInline muted={!full} controls={full} onError={r.refresh} className="size-full object-cover" />
      </div>
    );
  }
  if (r.story) {
    return (
      <div className={box}>
        <Player
          component={Reel}
          inputProps={{ story: r.story }}
          durationInFrames={timeline(r.story).total}
          fps={FPS}
          compositionWidth={WIDTH}
          compositionHeight={HEIGHT}
          style={{ width: "100%", height: "100%" }}
          autoPlay
          loop
          initiallyMuted={!full}
          controls={!!full}
          clickToPlay={!!full}
          acknowledgeRemotionLicense
        />
        {note && r.status !== "done" && (
          <span className="pointer-events-none absolute inset-x-1.5 bottom-1.5 flex items-center justify-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[10px] text-white backdrop-blur">
            {r.status === "error" ? (
              <><AlertCircle className="size-3 shrink-0" /><span className="truncate">{r.error}</span></>
            ) : (
              <><Loader2 className="size-3 shrink-0 animate-spin" />{r.phase === "uploading" ? "Saving MP4" : r.phase === "rendering" ? `Finishing MP4 · ${r.progress}%` : "Preparing MP4"}</>
            )}
          </span>
        )}
      </div>
    );
  }
  return (
    <div className={cn(box, "grid place-items-center p-3 text-center text-[11px] text-white/75")}>
      {r.status === "error" ? (
        <span className="flex flex-col items-center gap-1"><AlertCircle className="size-4" />{r.error}</span>
      ) : (
        <span className="flex flex-col items-center gap-1.5"><Loader2 className="size-4 animate-spin" />{r.status === "loading" ? "Loading…" : `Rendering ${r.progress}%`}</span>
      )}
    </div>
  );
}
