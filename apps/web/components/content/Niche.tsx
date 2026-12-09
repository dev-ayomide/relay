"use client";

import { motion } from "motion/react";
import { Eye, Heart } from "lucide-react";
import { cn } from "@/lib/cn";
import { NICHE, type NichePost } from "@/lib/mock-data";
import { SOURCE_META, SourceIcon } from "@/components/icons/brands";
import type { SourceStatus } from "@relay/shared/ui";
import { useLightbox } from "./Lightbox";
import { Play } from "lucide-react";

export type NicheProps = { posts?: NichePost[] };

function Thumb({ n, className, big, height, onClick }: { n: NichePost; className?: string; big?: boolean; height?: number; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={cn("relative overflow-hidden", className)} style={{ height, background: n.bg[0] }}>
      {n.cover ? (
        // Remote TikTok cover: no referrer so the CDN serves it; hidden if it fails, leaving the colour.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={n.cover} alt="" referrerPolicy="no-referrer" loading="lazy" className="absolute inset-0 size-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")} />
      ) : (
        <div className="absolute -top-1/4 -right-1/4 size-3/4 rounded-full bg-white/30 blur-2xl" />
      )}
      <div className={cn("absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/50 to-transparent", big ? "p-4 pt-16" : "p-2.5 pt-10")}>
        <div className={cn("leading-[1.15] font-semibold tracking-tight text-white", big ? "text-[19px]" : "text-[12.5px]")}>“{n.hook}”</div>
      </div>
      <div className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-black/35 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur">
        {n.metric === "likes" ? <Heart className="size-2.5" /> : <Eye className="size-2.5" />}{n.views}
      </div>
      <div className="absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-white/90"><SourceIcon source={n.platform} size={10} /></div>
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
          <div className="mt-1 px-0.5 text-[11px] leading-tight text-muted">
            <div className="truncate">{n.creator}</div>
            {(n.beats ?? n.er) && <div className="truncate text-mint" title={n.beats ?? n.er}>{n.beats ?? n.er}</div>}
          </div>
        </motion.div>
      ))}
    </div>
  );
}


/** What each platform managed: a count, or why it couldn't help (on hover). */
export function SourceStrip({ sources }: { sources: SourceStatus[] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-1.5">
      {sources.map((s) => {
        const name = SOURCE_META[s.platform].name;
        const ok = s.found > 0;
        const tip = ok ? `${s.found} posts from ${name}${s.cached ? `, saved ${new Date(s.cached).toLocaleDateString()} (live search failed)` : ""}` : `${name}: ${s.error ?? "nothing matched"}`;
        return (
          <span key={s.platform} title={tip} className={cn("flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ring-1 ring-line", ok ? "text-ink-2" : "text-faint")}>
            <SourceIcon source={s.platform} size={10} className={ok ? undefined : "opacity-40 grayscale"} />
            {ok ? `${s.found}${s.cached ? " · saved" : ""}` : "–"}
          </span>
        );
      })}
    </div>
  );
}
