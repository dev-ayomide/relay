"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X, ChevronLeft, ChevronRight, Play, Pause, Volume2, VolumeX, Eye, Heart, Clock, Sparkles, Wand2, Send, RefreshCw, Download, Bookmark, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { NICHE, VIDEO, type NichePost, type Scene } from "@/lib/mock-data";
import type { RenderedVideo } from "@relay/shared/schemas";
import { useRender } from "@/lib/client/use-render";
import { ReelMedia } from "./ReelMedia";
import { PlatformIcon, PLATFORM_META, SOURCE_META, SourceIcon, ToolMark, type Platform } from "@/components/icons/brands";
import type { Source } from "@relay/shared/schemas";
import { FakeFrame, usePlayback, fmt } from "./FakeVideo";

/** `posts` defaults to the sample board; research results pass their own. */
export type LightboxItem = { kind: "generated" } | { kind: "niche"; index: number; posts?: NichePost[] } | { kind: "render"; video: RenderedVideo };

type Ctx = { open: (item: LightboxItem) => void };
const LightboxCtx = createContext<Ctx>({ open: () => {} });
export const useLightbox = () => useContext(LightboxCtx);

/** Turn a niche post into a few "beats" so its preview plays like a real short. */
function nicheScenes(n: NichePost): Scene[] {
  const beats = [n.hook, ...n.why.map((w) => `→ ${w}`), n.creator];
  return beats.map((caption, i) => ({ caption, sub: "", bg: [i % 2 ? "#141418" : "#1d1d24", n.bg[i % 2], n.bg[(i + 1) % 2]] }));
}
function seconds(len: string) {
  const m = len.match(/(\d+):(\d+)/);
  return m ? +m[1] * 60 + +m[2] : 12;
}

export function LightboxProvider({ children, onAction }: { children: ReactNode; onAction?: (text: string) => void }) {
  const [item, setItem] = useState<LightboxItem | null>(null);
  const open = useCallback((i: LightboxItem) => setItem(i), []);
  const value = useMemo(() => ({ open }), [open]);
  const close = () => setItem(null);
  const step = (d: number) =>
    setItem((i) => {
      if (i?.kind !== "niche") return i;
      const n = (i.posts ?? NICHE).length;
      return { ...i, index: (i.index + d + n) % n };
    });

  useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault(); // so the panel underneath stays open
        close();
      }
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item]);

  return (
    <LightboxCtx.Provider value={value}>
      {children}
      <AnimatePresence>
        {item && (
          <motion.div key="lb" role="dialog" aria-modal="true" className="fixed inset-0 z-[60] flex items-center justify-center p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <div className="absolute inset-0 bg-[#0b0b0c]/70 backdrop-blur-md" onClick={close} />
            <motion.div
              initial={{ y: 24, scale: 0.97, opacity: 0 }}
              animate={{ y: 0, scale: 1, opacity: 1 }}
              exit={{ y: 16, scale: 0.98, opacity: 0 }}
              transition={{ type: "spring", bounce: 0.15, duration: 0.5 }}
              className="relative flex max-h-full items-stretch gap-4"
            >
              {item.kind === "niche" ? (
                <NicheView key={item.index} post={(item.posts ?? NICHE)[item.index]} onAction={(t) => { close(); onAction?.(t); }} />
              ) : item.kind === "render" ? (
                <RenderView video={item.video} onAction={(t) => { close(); onAction?.(t); }} />
              ) : (
                <GeneratedView onAction={(t) => { close(); onAction?.(t); }} />
              )}
            </motion.div>
            {item.kind === "niche" && (
              <>
                <button onClick={() => step(-1)} className="absolute top-1/2 left-5 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white ring-1 ring-white/15 backdrop-blur hover:bg-white/20" aria-label="Previous"><ChevronLeft className="size-5" /></button>
                <button onClick={() => step(1)} className="absolute top-1/2 right-5 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-white/10 text-white ring-1 ring-white/15 backdrop-blur hover:bg-white/20" aria-label="Next"><ChevronRight className="size-5" /></button>
              </>
            )}
            <button onClick={close} className="absolute top-5 right-5 grid size-10 place-items-center rounded-full bg-white/10 text-white ring-1 ring-white/15 backdrop-blur hover:bg-white/20" aria-label="Close"><X className="size-4" /></button>
          </motion.div>
        )}
      </AnimatePresence>
    </LightboxCtx.Provider>
  );
}

/* ---------------- the player ---------------- */

function Player({ scenes, duration, aspect = "9/16", platform, handle, caption }: { scenes: Scene[]; duration: number; aspect?: string; platform: Platform | Source; handle: string; caption: string }) {
  const pb = usePlayback(duration, scenes);
  const [muted, setMuted] = useState(true);
  const bar = useRef<HTMLDivElement>(null);
  const scrub = (x: number) => {
    const r = bar.current!.getBoundingClientRect();
    pb.seek(Math.max(0, Math.min(0.999, (x - r.left) / r.width)) * pb.duration);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === " ") {
        e.preventDefault();
        pb.setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pb]);
  const per = pb.duration / scenes.length;

  return (
    <div className="relative h-[min(80vh,740px)] overflow-hidden rounded-[28px] bg-black shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] ring-1 ring-white/10 transition-[aspect-ratio] duration-500 [container-type:inline-size]" style={{ aspectRatio: aspect }}>
      <FakeFrame scene={pb.scene} si={pb.si} className="absolute inset-0" />
      <button className="absolute inset-0" onClick={() => pb.setPlaying(!pb.playing)} aria-label={pb.playing ? "Pause" : "Play"} />
      {/* story-style beat segments */}
      <div className="pointer-events-none absolute inset-x-3 top-3 flex gap-1">
        {scenes.map((_, i) => (
          <div key={i} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/25">
            <div className="h-full bg-white" style={{ width: `${Math.max(0, Math.min(1, (pb.t - i * per) / per)) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-x-3 top-6 flex items-center gap-2 text-white">
        <span className="grid size-7 place-items-center rounded-full bg-white/90">{platform === "facebook" ? <PlatformIcon platform={platform} size={13} /> : <SourceIcon source={platform} size={13} />}</span>
        <span className="text-[12.5px] font-semibold drop-shadow">{handle}</span>
      </div>
      <AnimatePresence>
        {!pb.playing && (
          <motion.span initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.2 }} className="pointer-events-none absolute top-1/2 left-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white/85 shadow-float backdrop-blur">
            <Play className="size-6 translate-x-0.5 fill-ink text-ink" />
          </motion.span>
        )}
      </AnimatePresence>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent px-4 pt-16 pb-4 text-white">
        <div className="mb-3 line-clamp-2 text-[13px] leading-snug opacity-90">{caption}</div>
        <div className="flex items-center gap-2.5">
          <button onClick={() => pb.setPlaying(!pb.playing)} className="grid size-8 place-items-center rounded-full bg-white text-ink" aria-label={pb.playing ? "Pause" : "Play"}>
            {pb.playing ? <Pause className="size-3.5 fill-current" /> : <Play className="size-3.5 translate-x-px fill-current" />}
          </button>
          <div
            ref={bar}
            className="relative h-6 flex-1 cursor-pointer"
            onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); scrub(e.clientX); }}
            onPointerMove={(e) => e.buttons && scrub(e.clientX)}
          >
            <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-white/25" />
            <div className="absolute top-1/2 left-0 h-1 -translate-y-1/2 rounded-full bg-white" style={{ width: `${(pb.t / pb.duration) * 100}%` }} />
            <div className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow" style={{ left: `${(pb.t / pb.duration) * 100}%` }} />
          </div>
          <span className="font-mono text-[11px] tabular-nums opacity-80">{fmt(pb.t)} / {fmt(pb.duration)}</span>
          <button onClick={() => setMuted(!muted)} className="grid size-8 place-items-center rounded-full bg-white/15 backdrop-blur" aria-label={muted ? "Unmute" : "Mute"}>
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}

function Side({ children }: { children: ReactNode }) {
  return <div className="thin-scroll hidden w-[min(320px,38vw)] flex-col overflow-y-auto rounded-[24px] bg-white p-5 shadow-float md:flex">{children}</div>;
}

function Stat({ icon: I, label, value }: { icon: typeof Eye; label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface p-2.5">
      <div className="flex items-center gap-1 text-[10.5px] text-muted"><I className="size-3" />{label}</div>
      <div className="mt-0.5 text-[16px] font-semibold tracking-tight">{value}</div>
    </div>
  );
}

/**
 * A real TikTok or YouTube post. Opens on our own poster (the real cover, with play and open buttons)
 * and only loads the platform's embed player when asked: embeds bring cookie prompts and, in some
 * browsers, an "open in the app" screen, which shouldn't greet someone just browsing the board.
 * https://developers.tiktok.com/doc/embed-player · https://developers.google.com/youtube/player_parameters
 */
const EMBED: Partial<Record<Source, (id: string) => string>> = {
  tiktok: (id) => `https://www.tiktok.com/player/v1/${encodeURIComponent(id)}?autoplay=1&loop=1&rel=0&description=0&music_info=0`,
  youtube: (id) => `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0`,
};

function EmbedPlayer({ post }: { post: NichePost }) {
  const [play, setPlay] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const name = SOURCE_META[post.platform].name;
  const wide = post.platform === "youtube";
  return (
    <div
      className={cn("relative max-w-[calc(100vw-420px)] overflow-hidden rounded-[28px] bg-black shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] ring-1 ring-white/10", wide ? "w-[min(62vw,960px)]" : "h-[min(80vh,740px)]")}
      style={{ aspectRatio: wide ? "16/9" : "9/16" }}
    >
      {post.cover && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={post.cover} alt="" referrerPolicy="no-referrer" className={cn("absolute inset-0 size-full object-cover transition-opacity", play ? "opacity-30" : "opacity-100")} />
      )}
      {play ? (
        <>
          {!loaded && <div className="absolute inset-0 grid place-items-center text-[12px] text-white/80">Loading {name}’s player…</div>}
          <iframe
            src={EMBED[post.platform]!(post.videoId!)}
            title={`${name} video`}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => setLoaded(true)}
            className="absolute inset-0 size-full border-0"
          />
        </>
      ) : (
        <div className="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-black/80 via-black/10 to-black/30 p-5 text-white">
          <button onClick={() => setPlay(true)} className="absolute top-1/2 left-1/2 grid size-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white/90 shadow-float backdrop-blur transition-transform hover:scale-105" aria-label="Play here">
            <Play className="size-6 translate-x-0.5 fill-ink text-ink" />
          </button>
          <div className="flex items-center gap-2 text-[12.5px] font-semibold drop-shadow">
            <span className="grid size-7 place-items-center rounded-full bg-white/90"><SourceIcon source={post.platform} size={13} /></span>
            {post.creator}
            <span className="ml-auto flex items-center gap-1 rounded-full bg-black/40 px-2 py-0.5 text-[11px] font-medium backdrop-blur">{post.metric === "likes" ? <Heart className="size-3" /> : <Eye className="size-3" />}{post.views}</span>
          </div>
          <div className="mt-2 line-clamp-3 text-[15px] leading-snug font-semibold drop-shadow">“{post.hook}”</div>
          <div className="mt-4 flex gap-2">
            <button onClick={() => setPlay(true)} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-white text-[12.5px] font-medium text-ink"><Play className="size-3.5 fill-current" />Play here</button>
            {post.url && (
              <a href={post.url} target="_blank" rel="noopener noreferrer" className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-white/15 text-[12.5px] font-medium backdrop-blur hover:bg-white/25">
                Open on {name}<ArrowUpRight className="size-3.5" />
              </a>
            )}
          </div>
          <div className="mt-2 text-center text-[10.5px] text-white/60">Playing here loads {name}’s player, which may ask about cookies.</div>
        </div>
      )}
    </div>
  );
}

/** A real post with no video to play (a Bluesky thread, an image post): its picture or its words. */
function StillPost({ post }: { post: NichePost }) {
  const name = SOURCE_META[post.platform].name;
  return (
    <div className="relative flex h-[min(80vh,740px)] max-w-[calc(100vw-420px)] flex-col overflow-hidden rounded-[28px] bg-white shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] ring-1 ring-white/10" style={{ aspectRatio: "4/5" }}>
      {post.cover ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={post.cover} alt="" referrerPolicy="no-referrer" className="min-h-0 flex-1 object-cover" />
      ) : (
        <div className="grid min-h-0 flex-1 place-items-center px-10">
          <p className="line-clamp-[12] font-serif text-[28px] leading-[1.15] tracking-tight text-ink">“{post.hook}”</p>
        </div>
      )}
      <div className="flex items-center gap-2 border-t border-line px-5 py-4 text-[12.5px]">
        <SourceIcon source={post.platform} size={14} />
        <span className="font-medium">{post.creator}</span>
        <span className="ml-auto flex items-center gap-1 text-muted">{post.metric === "likes" ? <Heart className="size-3.5" /> : <Eye className="size-3.5" />}{post.views}</span>
        {post.url && (
          <a href={post.url} target="_blank" rel="noopener noreferrer" className="ml-2 flex items-center gap-1 rounded-full bg-ink px-3 py-1.5 text-[12px] font-medium text-white">
            Open on {name}<ArrowUpRight className="size-3.5" />
          </a>
        )}
      </div>
    </div>
  );
}

function NicheView({ post, onAction }: { post: NichePost; onAction: (t: string) => void }) {
  const stats = [
    post.metric === "likes" ? { icon: Heart, label: "Likes", value: post.views } : { icon: Eye, label: "Views", value: post.views },
    post.metric !== "likes" && post.er ? { icon: Sparkles, label: "Engage", value: post.er } : undefined,
    post.length ? { icon: Clock, label: "Length", value: post.length } : undefined,
  ].filter((s) => s !== undefined && !!s.value) as { icon: typeof Eye; label: string; value: string }[];
  return (
    <>
      {post.videoId && EMBED[post.platform] ? (
        <EmbedPlayer post={post} />
      ) : post.url ? (
        <StillPost post={post} />
      ) : (
        <Player scenes={nicheScenes(post)} duration={seconds(post.length)} platform={post.platform} handle={post.creator} caption={`“${post.hook}”`} />
      )}
      <Side>
        <div className="flex items-center gap-2 text-[12px] text-muted">
          <SourceIcon source={post.platform} size={12} />
          {SOURCE_META[post.platform].name} · {post.creator}
          {post.date && <span className="ml-auto">{new Date(post.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>}
        </div>
        <h3 className="mt-2 font-serif text-[26px] leading-[1.08] tracking-tight">“{post.hook}”</h3>
        {post.beats && <div className="mt-3 inline-flex self-start rounded-full bg-mint/10 px-2.5 py-1 text-[12px] font-medium text-mint">{post.beats}</div>}
        {stats.length > 0 && (
          <div className="mt-4 grid grid-cols-3 gap-1.5">
            {stats.map((st) => <Stat key={st.label} icon={st.icon} label={st.label} value={st.value} />)}
          </div>
        )}
        <div className="mt-5 flex items-center gap-1.5 text-[12px] font-medium"><Sparkles className="size-3.5 text-accent" />Why it works</div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {post.why.map((w) => <span key={w} className="rounded-full bg-accent-soft px-2.5 py-1 text-[12px] text-accent">{w}</span>)}
        </div>
        {post.url ? (
          <a href={post.url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-[12.5px] text-muted underline-offset-2 hover:text-ink hover:underline">Open on {SOURCE_META[post.platform].name}<ArrowUpRight className="size-3.5" /></a>
        ) : (
          <p className="mt-3 text-[12.5px] leading-relaxed text-muted">The hook names a specific, slightly embarrassing number in the first second. Viewers stay to see whether theirs is worse.</p>
        )}
        <div className="mt-auto flex flex-col gap-2 pt-6">
          <button onClick={() => onAction(`Make a video like “${post.hook}” for us`)} className="flex h-10 items-center justify-center gap-2 rounded-full bg-ink text-[13px] font-medium text-white"><Wand2 className="size-4" />Make one like this</button>
          <button className="flex h-10 items-center justify-center gap-2 rounded-full text-[13px] ring-1 ring-line hover:bg-surface"><Bookmark className="size-4" />Save to inspiration</button>
          <div className="text-center text-[11px] text-faint">← → to browse · space to pause · esc to close</div>
        </div>
      </Side>
    </>
  );
}

/** A video Relay made, with the real file and native controls. */
function RenderView({ video, onAction }: { video: RenderedVideo; onAction: (t: string) => void }) {
  const r = useRender(video.jobId);
  return (
    <>
      <div className="relative h-[min(80vh,740px)] max-w-[calc(100vw-420px)] overflow-hidden rounded-[28px] bg-black shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] ring-1 ring-white/10" style={{ aspectRatio: "9/16" }}>
        <ReelMedia r={r} full />
      </div>
      <Side>
        <div className="flex items-center gap-2 text-[12px] text-muted">Made by Relay · {r.story ? `Muse Image${r.story.voice ? " · ElevenLabs voice" : ""} · Remotion` : "Muse Image + LTX‑2.5"} · 0:{String(video.seconds).padStart(2, "0")}</div>
        <h3 className="mt-2 font-serif text-[26px] leading-[1.08] tracking-tight">{video.title}</h3>
        <div className="mt-4 text-[12px] font-medium">Caption</div>
        <p className="mt-1 text-[13px] leading-relaxed whitespace-pre-wrap text-ink-2">{video.caption}</p>
        <div className="mt-auto flex flex-col gap-2 pt-6">
          <button onClick={() => onAction(`Post the video "${video.title}" to Facebook, privately`)} className="flex h-10 items-center justify-center gap-2 rounded-full bg-ink text-[13px] font-medium text-white"><Send className="size-4" />Post it</button>
          <button onClick={() => onAction(`Review the video "${video.title}"`)} className="flex h-9 items-center justify-center gap-1.5 rounded-full text-[12.5px] ring-1 ring-line hover:bg-surface"><RefreshCw className="size-3.5" />Review it</button>
          {r.url && (
            <a href={r.url} download target="_blank" rel="noopener noreferrer" className="flex h-9 items-center justify-center gap-1.5 rounded-full text-[12.5px] ring-1 ring-line hover:bg-surface"><Download className="size-3.5" />Download</a>
          )}
        </div>
      </Side>
    </>
  );
}

const CUTS: { p: Platform; ar: string; label: string }[] = [
  { p: "tiktok", ar: "9/16", label: "9:16" },
  { p: "instagram", ar: "4/5", label: "4:5" },
  { p: "facebook", ar: "1/1", label: "1:1" },
];

function GeneratedView({ onAction }: { onAction: (t: string) => void }) {
  const [cut, setCut] = useState(0);
  const c = CUTS[cut];
  return (
    <>
      <Player scenes={VIDEO.scenes} duration={VIDEO.duration} aspect={c.ar} platform={c.p} handle={PLATFORM_META[c.p].handle} caption="I timed my “productive” day 😬 #deepwork #focus" />
      <Side>
        <div className="flex items-center gap-2 text-[12px] text-muted"><ToolMark tool="veo" size={16} />Made by Relay · {VIDEO.model} · 0:20</div>
        <h3 className="mt-2 font-serif text-[26px] leading-[1.08] tracking-tight">{VIDEO.title}</h3>
        <div className="mt-4 text-[12px] font-medium">Cut for</div>
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {CUTS.map((x, i) => (
            <button key={x.p} onClick={() => setCut(i)} className={cn("flex flex-col items-center gap-1.5 rounded-xl p-2.5 ring-1 transition-all", i === cut ? "bg-white shadow-float ring-ink" : "bg-surface ring-line hover:bg-white")}>
              <PlatformIcon platform={x.p} size={14} />
              <span className="text-[11.5px] font-medium">{x.label}</span>
            </button>
          ))}
        </div>
        <div className="mt-5 text-[12px] font-medium">Script</div>
        <div className="mt-2 space-y-1">
          {VIDEO.scenes.map((s) => (
            <div key={s.sub} className="flex gap-2 rounded-lg px-2 py-1.5 text-[12px] hover:bg-surface">
              <span className="w-8 shrink-0 font-mono text-[10.5px] text-faint">{s.sub.split(" ")[0]}</span>
              <span className="text-ink-2">{s.caption}</span>
            </div>
          ))}
        </div>
        <div className="mt-auto flex flex-col gap-2 pt-6">
          <button onClick={() => onAction("Post it")} className="flex h-10 items-center justify-center gap-2 rounded-full bg-ink text-[13px] font-medium text-white"><Send className="size-4" />Post it</button>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => onAction("Make another version with a punchier hook")} className="flex h-9 items-center justify-center gap-1.5 rounded-full text-[12.5px] ring-1 ring-line hover:bg-surface"><RefreshCw className="size-3.5" />Regenerate</button>
            <button className="flex h-9 items-center justify-center gap-1.5 rounded-full text-[12.5px] ring-1 ring-line hover:bg-surface"><Download className="size-3.5" />Download</button>
          </div>
        </div>
      </Side>
    </>
  );
}
