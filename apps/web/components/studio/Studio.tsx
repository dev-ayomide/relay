"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Brain, CalendarRange, PenLine, Radar, X, Plus, Trash2, GripVertical, Pin, Maximize2, Minimize2, Sparkles, Eye, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { CopyButton } from "@/components/ui/CopyButton";
import { useStore } from "@/lib/store";
import { DAYS, type PlanItem } from "@relay/shared/schemas";
import type { StudioTab } from "@/lib/types";
import { PlatformIcon, PLATFORM_META, type Platform } from "@/components/icons/brands";
import { useLightbox } from "@/components/content/Lightbox";
import { MemoryTab } from "./MemoryTab";

/**
 * Studio: the project's working material, beside the canvas. Whatever the agent produces lands here
 * (the calendar from plan_calendar, hooks from draft_content, posts from research) and the user edits it
 * directly instead of asking in chat. The agent sees the edited calendar on its next request. Memory
 * shows what Relay knows about the brand, with edit and forget.
 */

export const STUDIO_WIDTH = { normal: 400, wide: 680 } as const;

const TABS: { id: StudioTab; label: string; icon: typeof CalendarRange }[] = [
  { id: "calendar", label: "Calendar", icon: CalendarRange },
  { id: "copy", label: "Hooks", icon: PenLine },
  { id: "research", label: "Research", icon: Radar },
  { id: "memory", label: "Memory", icon: Brain },
];

/** Opens the panel from the top bar; shows how much is in each tab. */
export function StudioButtons() {
  const { state, project, openStudio } = useStore();
  const counts: Record<StudioTab, number> = { calendar: project.calendar?.length ?? 0, copy: project.library?.length ?? 0, research: project.research?.posts.length ?? 0, memory: 0 };
  return (
    <div className="flex items-center gap-0.5 rounded-full bg-white p-1 shadow-float ring-1 ring-black/5">
      {TABS.map(({ id, label, icon: I }) => {
        const on = state.studio === id;
        return (
          <button
            key={id}
            onClick={() => openStudio(on ? null : id)}
            aria-pressed={on}
            className={cn("flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] transition-colors", on ? "bg-ink text-white" : "text-ink-2 hover:bg-surface")}
          >
            <I className="size-3.5" />
            <span className="hidden lg:inline">{label}</span>
            {counts[id] > 0 && <span className={cn("rounded-full px-1.5 text-[10.5px] tabular-nums", on ? "bg-white/20" : "bg-surface-2 text-muted")}>{counts[id]}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function StudioPanel({ wide, onWide }: { wide: boolean; onWide: () => void }) {
  const { state, openStudio } = useStore();
  const tab = state.studio;
  // Escape closes the panel, unless you're typing or a lightbox/dialog is on top.
  useEffect(() => {
    if (!tab) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "Escape" || e.defaultPrevented || t?.closest("input, textarea, select, [contenteditable=true]") || document.querySelector("[aria-modal=true]")) return;
      openStudio(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, openStudio]);
  return (
    <AnimatePresence>
      {tab && (
        <motion.aside
          key="studio"
          initial={{ x: 40, opacity: 0 }}
          animate={{ x: 0, opacity: 1, width: wide ? STUDIO_WIDTH.wide : STUDIO_WIDTH.normal }}
          exit={{ x: 40, opacity: 0 }}
          transition={{ type: "spring", bounce: 0.1, duration: 0.45 }}
          className="absolute top-16 right-3 bottom-3 z-20 flex max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-[26px] bg-white/96 shadow-float ring-1 ring-black/[0.06] backdrop-blur-xl"
          aria-label="Studio"
        >
          <div className="flex items-center gap-1 border-b border-line px-3 py-2.5">
            {TABS.map(({ id, label, icon: I }) => (
              <button key={id} onClick={() => openStudio(id)} aria-label={label} className={cn("flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] transition-colors", tab === id ? "bg-surface-2 font-medium text-ink" : "text-muted hover:text-ink")}>
                <I className="size-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
            <div className="ml-auto flex items-center">
              <IconBtn label={wide ? "Narrow panel" : "Widen panel"} onClick={onWide} className="hidden md:grid">{wide ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}</IconBtn>
              <IconBtn label="Close panel" onClick={() => openStudio(null)}><X className="size-4" /></IconBtn>
            </div>
          </div>
          <div className="thin-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
            {tab === "calendar" && <CalendarTab wide={wide} />}
            {tab === "copy" && <CopyTab />}
            {tab === "research" && <ResearchTab wide={wide} />}
            {tab === "memory" && <MemoryTab />}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function IconBtn({ label, onClick, children, className }: { label: string; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button onClick={onClick} aria-label={label} title={label} className={cn("grid size-7 place-items-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-ink", className)}>
      {children}
    </button>
  );
}

function Empty({ icon: I, title, sub, action }: { icon: typeof CalendarRange; title: string; sub: string; action: string }) {
  const { send, chat } = useStore();
  return (
    <div className="grid h-full place-items-center p-8 text-center">
      <div>
        <span className="mx-auto grid size-11 place-items-center rounded-2xl bg-surface-2"><I className="size-5 text-muted" /></span>
        <div className="mt-3 text-[14px] font-medium">{title}</div>
        <p className="mx-auto mt-1 max-w-[260px] text-[12.5px] text-muted">{sub}</p>
        <button onClick={() => send(action)} disabled={chat.busy} className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-medium text-white disabled:opacity-40">
          <Sparkles className="size-3.5" />
          {action}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Calendar                                                            */
/* ------------------------------------------------------------------ */

const STATUS: PlanItem["status"][] = ["draft", "ready", "scheduled"];
const STATUS_STYLE: Record<PlanItem["status"], string> = {
  draft: "bg-surface-2 text-muted",
  ready: "bg-mint/12 text-mint",
  scheduled: "bg-accent-soft text-accent",
};
/** "8:30" → minutes, for sorting a day's posts. */
const minutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const pad = (t: string) => (/^\d:/.test(t) ? `0${t}` : t);

/** A post being dragged: which one, where the pointer is, and which day it's over. */
type Drag = { id: string; title: string; x: number; y: number; over: PlanItem["day"] | null };

function CalendarTab({ wide }: { wide: boolean }) {
  const { project, updatePost, addPost } = useStore();
  const [drag, setDrag] = useState<Drag | null>(null);
  const calendar = project.calendar;
  const items = calendar ?? [];
  const byDay = useMemo(() => Object.fromEntries(DAYS.map((d) => [d, (calendar ?? []).filter((x) => x.day === d).sort((a, b) => minutes(a.time) - minutes(b.time))])), [calendar]);

  if (!items.length) return <Empty icon={CalendarRange} title="No calendar yet" sub="Ask Relay to plan your week. You can edit every post here afterwards." action="Plan my content for next week" />;

  /**
   * Pointer-based dragging (mouse, touch and pen alike): the grip captures the pointer, the day
   * under the pointer is found with elementFromPoint, and dropping moves the post there.
   */
  const dayAt = (x: number, y: number) => (document.elementFromPoint(x, y)?.closest("[data-day]")?.getAttribute("data-day") as PlanItem["day"] | null) ?? null;
  const grip = (post: PlanItem) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ id: post.id, title: post.title, x: e.clientX, y: e.clientY, over: post.day });
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!drag || drag.id !== post.id) return;
      setDrag({ ...drag, x: e.clientX, y: e.clientY, over: dayAt(e.clientX, e.clientY) });
    },
    onPointerUp: () => {
      if (drag?.id === post.id && drag.over && drag.over !== post.day) updatePost(post.id, { day: drag.over });
      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
  });

  return (
    <div className={cn("p-3", drag && "cursor-grabbing select-none")}>
      <div className="mb-3 flex items-center justify-between px-1 text-[12px] text-muted">
        <span>{items.length} posts · drag the handle to move, click anything to edit</span>
      </div>
      <div className={cn("grid gap-2", wide ? "grid-cols-2" : "grid-cols-1")}>
        {DAYS.map((d) => (
          <section key={d} data-day={d} className={cn("rounded-2xl p-2 transition-colors", drag?.over === d ? "bg-accent-soft ring-1 ring-accent/30" : "bg-surface")} aria-label={d}>
            <div className="flex items-center justify-between px-1 pb-1.5">
              <span className="text-[12px] font-medium">{d}<span className="ml-1.5 font-normal text-faint">{byDay[d].length || ""}</span></span>
              <button onClick={() => addPost(d)} className="flex h-6 items-center gap-1 rounded-full px-2 text-[11px] text-muted hover:bg-white hover:text-ink" aria-label={`Add a post on ${d}`}>
                <Plus className="size-3" />Add
              </button>
            </div>
            <div className="space-y-1.5">
              <AnimatePresence initial={false}>
                {byDay[d].map((x) => <PostCard key={x.id} post={x} grip={grip(x)} dragging={drag?.id === x.id} />)}
              </AnimatePresence>
              {byDay[d].length === 0 && <div className="rounded-xl border border-dashed border-line-2 py-3 text-center text-[11px] text-faint">Rest day · drop a post here</div>}
            </div>
          </section>
        ))}
      </div>
      {drag && (
        <div className="pointer-events-none fixed z-[70] w-[220px] -translate-x-3 -translate-y-1/2 rounded-xl bg-white px-3 py-2 text-[12.5px] font-medium shadow-float ring-1 ring-accent/40" style={{ left: drag.x, top: drag.y }}>
          {drag.title}
          <div className="text-[10.5px] font-normal text-muted">{drag.over ? `Move to ${drag.over}` : "Drop on a day"}</div>
        </div>
      )}
    </div>
  );
}

function PostCard({ post, grip, dragging }: { post: PlanItem; grip: React.HTMLAttributes<HTMLSpanElement>; dragging: boolean }) {
  const { updatePost, removePost } = useStore();
  const platforms: Platform[] = ["tiktok", "instagram", "facebook"];
  const nextPlatform = platforms[(platforms.indexOf(post.platform) + 1) % platforms.length];
  const nextStatus = STATUS[(STATUS.indexOf(post.status) + 1) % STATUS.length];
  return (
    <motion.div layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: dragging ? 0.4 : 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} className="group rounded-xl bg-white p-2 shadow-soft ring-1 ring-black/5">
      <div className="flex items-center gap-1.5">
        <span {...grip} className="grid size-5 shrink-0 cursor-grab touch-none place-items-center rounded text-faint hover:bg-surface hover:text-ink active:cursor-grabbing" aria-hidden>
          <GripVertical className="size-3.5" />
        </span>
        <button onClick={() => updatePost(post.id, { platform: nextPlatform })} title={`${PLATFORM_META[post.platform].name} · click to switch`} aria-label={`Platform: ${PLATFORM_META[post.platform].name}. Switch to ${PLATFORM_META[nextPlatform].name}`} className="shrink-0 rounded-md hover:ring-2 hover:ring-line">
          <PlatformIcon platform={post.platform} size={11} mode="tile" />
        </button>
        {/* Keyboard-friendly way to move a post: pick the day. */}
        <select value={post.day} onChange={(e) => updatePost(post.id, { day: e.target.value as PlanItem["day"] })} aria-label="Day" className="shrink-0 cursor-pointer rounded-md bg-transparent text-[11px] text-muted outline-none hover:bg-surface focus:bg-surface">
          {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <input
          type="time"
          value={pad(post.time)}
          onChange={(e) => e.target.value && updatePost(post.id, { time: e.target.value })}
          className="w-[74px] shrink-0 rounded-md bg-transparent px-1 font-mono text-[11px] text-muted outline-none hover:bg-surface focus:bg-surface"
          aria-label="Time"
        />
        <input value={post.format} onChange={(e) => updatePost(post.id, { format: e.target.value.slice(0, 40) })} className="min-w-0 flex-1 rounded-md bg-transparent px-1 text-[11px] text-muted outline-none hover:bg-surface focus:bg-surface" aria-label="Format" />
        <button onClick={() => updatePost(post.id, { status: nextStatus })} title="Click to change status" className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10.5px] capitalize", STATUS_STYLE[post.status])}>{post.status}</button>
        <button onClick={() => removePost(post.id)} aria-label="Delete post" className="grid size-6 shrink-0 place-items-center rounded-md text-faint opacity-0 transition-opacity group-hover:opacity-100 hover:bg-surface hover:text-danger focus:opacity-100">
          <Trash2 className="size-3.5" />
        </button>
      </div>
      <AutoText value={post.title} onChange={(title) => updatePost(post.id, { title: title.slice(0, 140) })} className="mt-1 text-[13px] leading-snug font-medium" label="Post title" />
    </motion.div>
  );
}

/** A textarea that grows with its content and looks like plain text until focused. */
function AutoText({ value, onChange, className, label }: { value: string; onChange: (v: string) => void; className?: string; label: string }) {
  return (
    <textarea
      value={value}
      rows={1}
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
      onInput={(e) => {
        const t = e.currentTarget;
        t.style.height = "auto";
        t.style.height = `${t.scrollHeight}px`;
      }}
      ref={(t) => {
        if (t) {
          t.style.height = "auto";
          t.style.height = `${t.scrollHeight}px`;
        }
      }}
      className={cn("block w-full resize-none overflow-hidden rounded-md bg-transparent px-1 py-0.5 outline-none hover:bg-surface focus:bg-surface", className)}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Hooks & copy                                                        */
/* ------------------------------------------------------------------ */

function CopyTab() {
  const { project, updateCopy, removeCopy } = useStore();
  const [filter, setFilter] = useState<"all" | "pinned">("all");
  const all = project.library ?? [];
  const items = filter === "pinned" ? all.filter((x) => x.pinned) : all;
  const batches = useMemo(() => {
    const out: { key: string; title: string; at: number; items: typeof items }[] = [];
    for (const it of items) {
      const key = `${it.batch}-${it.createdAt}`;
      const b = out.find((x) => x.key === key);
      if (b) b.items.push(it);
      else out.push({ key, title: it.batch, at: it.createdAt, items: [it] });
    }
    return out;
  }, [items]);

  if (!all.length) return <Empty icon={PenLine} title="No hooks yet" sub="Hooks, captions and scripts Relay writes are kept here to copy, edit and pin." action="Write 5 hooks for TikTok" />;

  return (
    <div className="p-3">
      <div className="mb-3 flex items-center gap-1 px-1">
        {(["all", "pinned"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={cn("h-7 rounded-full px-3 text-[12px] capitalize", filter === f ? "bg-ink text-white" : "text-muted hover:bg-surface")}>
            {f} <span className="opacity-60">{f === "all" ? all.length : all.filter((x) => x.pinned).length}</span>
          </button>
        ))}
      </div>
      {batches.length === 0 && <p className="px-2 py-6 text-center text-[12.5px] text-muted">Pin a line to keep it at hand.</p>}
      <div className="space-y-3">
        {batches.map((b) => (
          <section key={b.key} className="rounded-2xl bg-surface p-2">
            <div className="flex items-center justify-between px-1.5 pb-1.5 text-[11.5px] text-muted">
              <span className="font-medium text-ink">{b.title}</span>
              <span className="flex items-center gap-1">
                {new Date(b.at).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}
                <CopyButton text={b.items.map((x) => x.text).join("\n")} label="Copy all" />
              </span>
            </div>
            <div className="space-y-1">
              {b.items.map((it) => (
                <div key={it.id} className="group flex items-start gap-1 rounded-xl bg-white p-1.5 shadow-soft ring-1 ring-black/5">
                  <AutoText value={it.text} onChange={(text) => updateCopy(it.id, { text })} className="text-[13px] leading-snug" label="Copy text" />
                  <div className="flex shrink-0 items-center opacity-60 transition-opacity group-hover:opacity-100">
                    <button onClick={() => updateCopy(it.id, { pinned: !it.pinned })} aria-label={it.pinned ? "Unpin" : "Pin"} aria-pressed={!!it.pinned} className={cn("grid size-6 place-items-center rounded-md hover:bg-surface", it.pinned ? "text-accent" : "text-faint")}>
                      <Pin className={cn("size-3.5", it.pinned && "fill-current")} />
                    </button>
                    <CopyButton text={it.text} label="Copy" />
                    <button onClick={() => removeCopy(it.id)} aria-label="Delete" className="grid size-6 place-items-center rounded-md text-faint hover:bg-surface hover:text-danger">
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}


/* ------------------------------------------------------------------ */
/* Research                                                            */
/* ------------------------------------------------------------------ */

function ResearchTab({ wide }: { wide: boolean }) {
  const { project, send, chat } = useStore();
  const lb = useLightbox();
  const r = project.research;
  if (!r) return <Empty icon={Radar} title="No research yet" sub="Relay pulls the top posts in your niche and groups what makes them work." action="What's working in my niche right now?" />;
  return (
    <div className="p-3">
      <div className="mb-2 flex items-center justify-between gap-2 px-1 text-[12px] text-muted">
        <span className="min-w-0 truncate">{r.posts.length} posts · {[r.query ? `“${r.query}”` : "", r.hashtags.length ? `#${r.hashtags.join(" #")}` : ""].filter(Boolean).join(" · ")}</span>
        <button onClick={() => send(r.query ? `Refresh the research on “${r.query}”` : "Refresh the niche research")} disabled={chat.busy} className="flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 hover:bg-surface hover:text-ink disabled:opacity-40">
          <RefreshCw className="size-3" />Refresh
        </button>
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5 px-1">
        {r.patterns.map((p) => (
          <span key={p.name} title={p.why} className="rounded-full bg-accent-soft px-2.5 py-1 text-[11.5px] text-accent">{p.name} <span className="opacity-60">· {Math.round(p.share)}%</span></span>
        ))}
      </div>
      <div className={cn("grid gap-2", wide ? "grid-cols-4" : "grid-cols-2")}>
        {r.posts.map((p, i) => (
          <button key={p.id} onClick={() => lb.open({ kind: "niche", posts: r.posts, index: i })} className="group relative aspect-[9/14] overflow-hidden rounded-xl text-left ring-1 ring-black/5" style={{ background: p.bg[0] }}>
            {p.cover && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.cover} alt="" referrerPolicy="no-referrer" loading="lazy" className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" onError={(e) => (e.currentTarget.style.display = "none")} />
            )}
            <span className="absolute top-1.5 left-1.5 flex items-center gap-1 rounded-full bg-black/40 px-1.5 py-0.5 text-[10px] text-white backdrop-blur"><Eye className="size-2.5" />{p.views}</span>
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-2 pt-8">
              <div className="line-clamp-3 text-[11.5px] leading-tight font-semibold text-white">“{p.hook}”</div>
              <div className="mt-0.5 truncate text-[10px] text-white/75">{p.creator} · {p.er}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
