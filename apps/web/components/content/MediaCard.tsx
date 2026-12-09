"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Images } from "lucide-react";
import type { MediaSet } from "@relay/shared/schemas";
import { cn } from "@/lib/cn";
import { CopyButton } from "@/components/ui/CopyButton";

/** A finished carousel or image: the slides to swipe through, and the caption to post with them. */
export function MediaCard({ set }: { set: MediaSet }) {
  const strip = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const n = set.slides.length;
  const go = (i: number) => {
    const el = strip.current;
    const target = el?.children[Math.max(0, Math.min(n - 1, i))] as HTMLElement | undefined;
    if (el && target) el.scrollTo({ left: target.offsetLeft - el.offsetLeft, behavior: "smooth" });
  };
  const onScroll = () => {
    const el = strip.current;
    const first = el?.children[0] as HTMLElement | undefined;
    if (el && first) setAt(Math.round(el.scrollLeft / (first.offsetWidth + 8)));
  };

  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <div className="flex items-center gap-1.5 border-b border-line px-3 py-2 text-[11.5px] text-muted">
        <Images className="size-3.5" />
        <span className="min-w-0 flex-1 truncate">{set.kind === "image" ? "Image" : `Carousel · ${n} slides`} · {set.title}</span>
        {n > 1 && <span className="tabular-nums">{Math.min(at + 1, n)}/{n}</span>}
      </div>
      <div className="group relative">
        <div ref={strip} onScroll={onScroll} className="flex snap-x snap-mandatory gap-2 overflow-x-auto p-3 [scrollbar-width:none]">
          {set.slides.map((s, i) => (
            <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" className={cn("shrink-0 snap-start overflow-hidden rounded-xl ring-1 ring-line", n > 1 ? "w-[62%]" : "w-full")} title={`Slide ${i + 1}: open full size`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.url} alt={s.text} loading="lazy" className="aspect-[4/5] w-full object-cover" />
            </a>
          ))}
        </div>
        {n > 1 && (
          <>
            <button onClick={() => go(at - 1)} disabled={at === 0} aria-label="Previous slide" className="absolute top-1/2 left-4 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow-float opacity-0 transition-opacity group-hover:opacity-100 disabled:hidden"><ChevronLeft className="size-4" /></button>
            <button onClick={() => go(at + 1)} disabled={at >= n - 1} aria-label="Next slide" className="absolute top-1/2 right-4 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow-float opacity-0 transition-opacity group-hover:opacity-100 disabled:hidden"><ChevronRight className="size-4" /></button>
          </>
        )}
      </div>
      <div className="group relative mx-3 mb-3 rounded-xl bg-surface px-3 py-2 text-[12.5px] leading-snug">
        <div className="text-[10.5px] text-muted">Caption</div>
        <p className="mt-0.5 line-clamp-4 whitespace-pre-wrap">{set.caption}</p>
        <CopyButton text={set.caption} className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100" />
      </div>
      <div className="flex items-center justify-between border-t border-line px-3 py-2 text-[12px] text-muted">
        <span>4:5 · made on the server, ready to post</span>
        <a href={set.slides[at]?.url ?? set.slides[0].url} download className="flex items-center gap-1 rounded-full px-2.5 py-1 font-medium text-ink ring-1 ring-line hover:bg-surface">
          <Download className="size-3" />Slide {Math.min(at + 1, n)}
        </a>
      </div>
    </div>
  );
}

/** The first slide, small: for the canvas and the post card. */
export function MediaThumb({ urls, className }: { urls: string[]; className?: string }) {
  return (
    <div className={cn("flex gap-1", className)}>
      {urls.slice(0, 3).map((u) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={u} src={u} alt="" className="aspect-[4/5] min-w-0 flex-1 rounded-md object-cover ring-1 ring-line" />
      ))}
    </div>
  );
}
