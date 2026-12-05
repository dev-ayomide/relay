"use client";

import { useState } from "react";
import { AnimatePresence, motion, useMotionValue, useTransform } from "motion/react";
import { Eye, Bookmark, X, Heart, Sparkles, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { NICHE, type NichePost } from "@/lib/mock-data";
import { PlatformIcon } from "@/components/icons/brands";
import { useLightbox } from "./Lightbox";
import { Play } from "lucide-react";

export type NicheProps = { posts?: NichePost[] };

function Thumb({ n, className, big, height, onClick }: { n: NichePost; className?: string; big?: boolean; height?: number; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={cn("relative overflow-hidden", className)} style={{ height, background: `linear-gradient(160deg, ${n.bg[0]}, ${n.bg[1]})` }}>
      {n.cover ? (
        // Remote TikTok cover: no referrer so the CDN serves it; hidden if it fails, leaving the gradient.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={n.cover} alt="" referrerPolicy="no-referrer" loading="lazy" className="absolute inset-0 size-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")} />
      ) : (
        <div className="absolute -top-1/4 -right-1/4 size-3/4 rounded-full bg-white/30 blur-2xl" />
      )}
      <div className={cn("absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/50 to-transparent", big ? "p-4 pt-16" : "p-2.5 pt-10")}>
        <div className={cn("leading-[1.15] font-semibold tracking-tight text-white", big ? "text-[19px]" : "text-[12.5px]")}>“{n.hook}”</div>
      </div>
      <div className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-black/35 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur">
        <Eye className="size-2.5" />{n.views}
      </div>
      <div className="absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-white/90"><PlatformIcon platform={n.platform} size={10} /></div>
      <span className="pointer-events-none absolute inset-0 grid place-items-center opacity-0 transition-opacity group-hover:opacity-100"><span className="grid size-9 place-items-center rounded-full bg-white/90 shadow-float"><Play className="size-3.5 translate-x-px fill-ink text-ink" /></span></span>
    </div>
  );
}

/* A — masonry board */
export function NicheMasonry({ posts = NICHE }: NicheProps) {
  const lb = useLightbox();
  return (
    <div className="columns-2 gap-2 [column-fill:_balance] sm:columns-3">
      {posts.map((n, i) => (
        <motion.div key={n.id} initial={{ opacity: 0, y: 10, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ delay: i * 0.06 }} className="group mb-2 break-inside-avoid">
          <div className="cursor-pointer overflow-hidden rounded-xl ring-1 ring-black/5" onClick={() => lb.open({ kind: "niche", posts, index: i })}>
            <Thumb n={n} className="w-full transition-transform duration-500 group-hover:scale-[1.02]" height={Math.round(n.h * 0.66)} />
          </div>
          <div className="mt-1 flex items-center justify-between px-0.5 text-[11px] text-muted">
            <span className="truncate">{n.creator}</span>
            <span className="text-mint">{n.er}</span>
          </div>
        </motion.div>
      ))}
    </div>
  );
}

/* B — ranked list with the "why it works" breakdown */
export function NicheRanked({ posts = NICHE }: NicheProps) {
  const lb = useLightbox();
  const max = Math.max(...posts.map((p) => p.viewsN));
  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <div className="flex items-center justify-between border-b border-line px-3 py-2 text-[11.5px] text-muted">
        <span className="flex items-center gap-1.5"><Sparkles className="size-3.5 text-accent" />Top posts in your niche · 30 days</span>
        <span>views / followers</span>
      </div>
      {posts.map((n, i) => (
        <motion.div key={n.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }} onClick={() => lb.open({ kind: "niche", posts, index: i })} className="group flex cursor-pointer items-center gap-3 border-b border-line px-3 py-2.5 last:border-0 hover:bg-surface">
          <span className="w-4 text-center font-mono text-[12px] text-faint">{i + 1}</span>
          <Thumb n={n} className="aspect-[9/14] w-10 shrink-0 rounded-lg [&>div:nth-child(2)]:hidden [&>div:nth-child(3)]:hidden" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium">“{n.hook}”</div>
            <div className="mt-1 flex flex-wrap gap-1">
              {n.why.map((w) => <span key={w} className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[10.5px] text-ink-2">{w}</span>)}
            </div>
          </div>
          <div className="w-24 shrink-0">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium">{n.views}</span>
              <span className="text-mint">{n.er}</span>
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface-2">
              <motion.div initial={{ width: 0 }} animate={{ width: `${(n.viewsN / max) * 100}%` }} transition={{ delay: 0.2 + i * 0.05, duration: 0.6 }} className="h-full rounded-full bg-ink" />
            </div>
          </div>
          <ArrowUpRight className="size-3.5 text-faint opacity-0 group-hover:opacity-100" />
        </motion.div>
      ))}
    </div>
  );
}

/* C — swipe deck: keep what inspires you, skip the rest */
export function NicheDeck({ posts = NICHE }: NicheProps) {
  const lb = useLightbox();
  const [i, setI] = useState(0);
  const [saved, setSaved] = useState<string[]>([]);
  const next = (keep: boolean) => {
    if (keep) setSaved((s) => [...s, posts[i % posts.length].id]);
    setI((x) => x + 1);
  };
  return (
    <div className="flex items-center gap-4">
      <div className="relative h-[300px] w-[200px] shrink-0">
        <AnimatePresence>
          {[2, 1, 0].map((k) => {
            const n = posts[(i + k) % posts.length];
            return <DeckCard key={`${n.id}-${i + k}`} n={n} depth={k} onSwipe={next} onOpen={() => lb.open({ kind: "niche", posts, index: (i + k) % posts.length })} />;
          })}
        </AnimatePresence>
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] tracking-wider text-faint uppercase">Why it works</div>
        <AnimatePresence mode="wait">
          <motion.div key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
            <div className="mt-1 flex flex-wrap gap-1">
              {posts[i % posts.length].why.map((w) => <span key={w} className="rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] text-accent">{w}</span>)}
            </div>
            <div className="mt-2 text-[12px] text-muted">{posts[i % posts.length].creator} · {posts[i % posts.length].length} · {posts[i % posts.length].er} engagement</div>
          </motion.div>
        </AnimatePresence>
        <div className="mt-4 flex gap-2">
          <button onClick={() => next(false)} className="grid size-10 place-items-center rounded-full bg-white ring-1 ring-line hover:bg-surface" aria-label="Skip"><X className="size-4" /></button>
          <button onClick={() => next(true)} className="grid size-10 place-items-center rounded-full bg-ink text-white" aria-label="Save to inspiration"><Heart className="size-4" /></button>
        </div>
        <div className="mt-3 flex items-center gap-1 text-[11.5px] text-muted"><Bookmark className="size-3" />{saved.length} saved to inspiration</div>
      </div>
    </div>
  );
}

function DeckCard({ n, depth, onSwipe, onOpen }: { n: NichePost; depth: number; onSwipe: (keep: boolean) => void; onOpen: () => void }) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-150, 150], [-12, 12]);
  return (
    <motion.div
      className="absolute inset-0"
      style={{ x, rotate, zIndex: 3 - depth }}
      initial={{ scale: 0.9, y: 16, opacity: 0 }}
      animate={{ scale: 1 - depth * 0.05, y: depth * 10, opacity: 1 }}
      exit={{ x: x.get() >= 0 ? 260 : -260, opacity: 0, transition: { duration: 0.3 } }}
      drag={depth === 0 ? "x" : false}
      dragConstraints={{ left: 0, right: 0 }}
      onDragEnd={(_, info) => {
        if (Math.abs(info.offset.x) > 90) onSwipe(info.offset.x > 0);
      }}
    >
      <Thumb n={n} big onClick={onOpen} className="group size-full cursor-grab rounded-2xl shadow-float ring-1 ring-black/5 active:cursor-grabbing" />
    </motion.div>
  );
}

export const NICHE_VARIANTS = [NicheMasonry, NicheRanked, NicheDeck];
