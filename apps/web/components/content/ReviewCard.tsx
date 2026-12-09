"use client";

import { useRef } from "react";
import { motion } from "motion/react";
import { Crosshair, FileText, FileVideo, Images } from "lucide-react";
import { cn } from "@/lib/cn";
import { reviewUnit, type Review } from "@relay/shared/schemas";
import { useRender } from "@/lib/client/use-render";
import { Checks } from "./DraftCard";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const KIND = { fix: "bg-amber/15 text-amber-ink", keep: "bg-mint/12 text-mint", try: "bg-accent-soft text-accent" } as const;
const tone = (n: number) => (n >= 75 ? "bg-mint" : n >= 50 ? "bg-amber" : "bg-danger");

function Ring({ value }: { value: number }) {
  const r = 22, c = 2 * Math.PI * r;
  return (
    <span className="relative grid size-14 shrink-0 place-items-center">
      <svg width="56" height="56" viewBox="0 0 56 56" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="28" cy="28" r={r} fill="none" stroke="var(--color-surface-2)" strokeWidth="5" />
        <motion.circle cx="28" cy="28" r={r} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - value / 100) }} transition={{ duration: 0.8 }} className={value >= 75 ? "text-mint" : value >= 50 ? "text-amber" : "text-danger"} />
      </svg>
      <span className="text-[16px] font-semibold tabular-nums">{value}</span>
    </span>
  );
}

const ICON = { render: FileVideo, upload: FileVideo, set: Images, draft: FileText, text: FileText } as const;

/**
 * A review: Muse Spark's judgement, with what was measured shown as facts (SAM 3.1 for a video, the
 * checks in code for everything else). For a video Relay made, the fixes are timestamps you can
 * click to jump the player there; for slides and posts they point at a slide or paragraph.
 */
export function ReviewCard({ review }: { review: Review }) {
  const render = useRender(review.source.kind === "render" ? review.source.id : undefined);
  const player = useRef<HTMLVideoElement>(null);
  const seek = (t: number) => {
    const v = player.current;
    if (!v) return;
    v.currentTime = t;
    void v.play().catch(() => {});
  };
  const t = review.tracking;
  const video = reviewUnit(review) === "sec";
  const Icon = ICON[review.source.kind];
  const failed = review.checks?.filter((c) => !c.ok) ?? [];

  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <div className="flex gap-3 p-3">
        <Ring value={Math.round(review.score)} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11.5px] text-muted"><Icon className="size-3.5" /><span className="truncate">{review.source.name}</span></div>
          <p className="mt-1 text-[13px] leading-snug">{review.summary}</p>
        </div>
        {render.url && <video ref={player} src={render.url} muted playsInline controls={false} onError={render.refresh} className="aspect-[9/16] w-[64px] shrink-0 rounded-lg bg-ink object-cover" aria-label="The reviewed video" />}
      </div>

      {review.slides && review.slides.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto border-t border-line px-3 py-2">
          {review.slides.map((url, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={url} src={url} alt={`Slide ${i + 1}`} className="aspect-[4/5] w-[60px] shrink-0 rounded-md bg-surface-2 object-cover ring-1 ring-line" />
          ))}
        </div>
      )}

      {review.checks && (
        <div className="space-y-1 border-t border-line px-3 py-2">
          <Checks checks={review.checks} />
          {failed.map((c) => <p key={c.id} className="text-[11.5px] leading-snug text-amber-ink">{c.note}</p>)}
        </div>
      )}

      {t && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-3 py-2 text-[11.5px]">
          <span className="flex items-center gap-1 text-muted"><Crosshair className="size-3.5" />Measured (SAM 3.1): “{t.concept}”</span>
          {t.firstSeenSec === null ? (
            <span className="rounded-full bg-danger-soft px-2 py-0.5 text-danger-ink">never on screen</span>
          ) : (
            <>
              <span className="rounded-full bg-surface-2 px-2 py-0.5">first seen {t.firstSeenSec}s</span>
              <span className="rounded-full bg-surface-2 px-2 py-0.5">on screen {t.onScreenPct}%</span>
              <span className="rounded-full bg-surface-2 px-2 py-0.5">{t.sizePct}% of frame</span>
            </>
          )}
        </div>
      )}

      <div className="space-y-2 border-t border-line px-3 py-2.5">
        {review.rubric.map((r) => (
          <div key={r.label}>
            <div className="flex items-center gap-2 text-[12px]">
              <span className="w-32 shrink-0 truncate font-medium">{r.label}</span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2"><motion.span className={cn("block h-full rounded-full", tone(r.score))} initial={{ width: 0 }} animate={{ width: `${r.score}%` }} transition={{ duration: 0.6 }} /></span>
              <span className="w-7 text-right tabular-nums text-muted">{Math.round(r.score)}</span>
            </div>
            <p className="mt-0.5 text-[11.5px] leading-snug text-muted">{r.note}</p>
          </div>
        ))}
      </div>

      {review.fixes.length > 0 && (
        <div className="space-y-1 border-t border-line px-3 py-2.5">
          {review.fixes.map((f, i) => (
            <button key={i} onClick={() => seek(f.at)} disabled={!video || !render.url} className="flex w-full items-start gap-2 rounded-lg px-1 py-1 text-left text-[12.5px] transition-colors enabled:hover:bg-surface">
              <span className="mt-px w-9 shrink-0 font-mono text-[11px] text-faint">{video ? clock(f.at) : f.at === 0 ? "cap." : `#${f.at}`}</span>
              <span className={cn("mt-px shrink-0 rounded-full px-1.5 text-[10.5px] capitalize", KIND[f.kind])}>{f.kind}</span>
              <span className="leading-snug">{f.text}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
