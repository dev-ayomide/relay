"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Undo2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { newId, useStore } from "@/lib/store";
import { DAYS, type PlanItem } from "@relay/shared/schemas";
import { PlatformIcon, PLATFORM_META, PLATFORMS, type Platform } from "@/components/icons/brands";
import { clock, hourLabel } from "@/lib/post-group";
import { PostEditor } from "./PostEditor";

/**
 * The week as a time grid: days across, hours down. Drag a post to another day or hour (pointer
 * events, so mouse, touch and pen alike), click it to edit. In the narrow panel it shows one day at a
 * time, and the day chips above it take drops too.
 */

type Day = PlanItem["day"];
type Slot = { day: Day; h: number | null };
type Drag = { id: string; title: string; sx: number; sy: number; x: number; y: number; moved: boolean; over: Slot | null };
type Undo = { id: string; day: Day; time: string; text: string };

const STATUS_DOT: Record<PlanItem["status"], string> = { draft: "bg-amber", ready: "bg-mint", scheduled: "bg-accent", posted: "bg-ink" };
const STATUS_NAME: Record<PlanItem["status"], string> = { draft: "Draft", ready: "Ready", scheduled: "Scheduled", posted: "Posted" };

const slotAt = (x: number, y: number): Slot | null => {
  const el = document.elementFromPoint(x, y)?.closest("[data-slot]");
  if (!el) return null;
  const [day, h] = (el.getAttribute("data-slot") ?? "").split("|");
  return DAYS.includes(day as Day) ? { day: day as Day, h: h ? Number(h) : null } : null;
};
const sameSlot = (a: Slot | null, b: Slot | null) => !!a && !!b && a.day === b.day && a.h === b.h;

export function CalendarWeek({ wide }: { wide: boolean }) {
  const { project, editCalendar, updatePost } = useStore();
  const calendar = useMemo(() => project.calendar ?? [], [project.calendar]);
  const [hidden, setHidden] = useState<Platform[]>([]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [day, setDay] = useState<Day>(() => calendar[0]?.day ?? "Mon");
  const undoTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const shown = calendar.filter((p) => !hidden.includes(p.platform));
  // One day at a time: bring that day's first post into view, since evening posts sit below the fold.
  const firstHour = Math.min(...calendar.filter((p) => p.day === day && !hidden.includes(p.platform)).map((p) => clock(p.time).h));
  useEffect(() => {
    if (wide || !Number.isFinite(firstHour)) return;
    document.querySelector(`[data-slot="${day}|${firstHour}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [wide, day, firstHour]);
  const used = PLATFORMS.filter((p) => project.connected.includes(p) || calendar.some((x) => x.platform === p));
  const hours = useMemo(() => {
    const hs = calendar.map((p) => clock(p.time).h);
    const from = Math.min(9, ...hs);
    const to = Math.max(21, ...hs);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  }, [calendar]);
  const days: readonly Day[] = wide ? DAYS : [day];
  const at = (d: Day, h: number) => shown.filter((p) => p.day === d && clock(p.time).h === h).sort((a, b) => clock(a.time).m - clock(b.time).m);
  const versions = (p: PlanItem) => (p.group ? calendar.filter((x) => x.group === p.group && x.id !== p.id).map((x) => x.platform) : []);

  const moveTo = (post: PlanItem, to: Slot) => {
    const { h, m } = clock(post.time);
    const time = to.h === null ? post.time : `${to.h}:${String(m).padStart(2, "0")}`;
    if (post.day === to.day && clock(time).h === h) return;
    updatePost(post.id, { day: to.day, time });
    if (!wide) setDay(to.day);
    const c = clock(time);
    clearTimeout(undoTimer.current);
    setUndo({ id: post.id, day: post.day, time: post.time, text: `Moved “${post.title}” to ${to.day}, ${hourLabel(c.h, c.m)}.` });
    undoTimer.current = setTimeout(() => setUndo(null), 10000);
  };

  const create = () => {
    const platform = project.connected[0] ?? "instagram";
    const id = newId("post");
    editCalendar((cal) => [...cal, { id, day, time: "12:00", platform, format: platform === "tiktok" ? "Reel 0:20" : "Image", title: "New post", status: "draft" }]);
    setOpen(id);
    setFresh(id);
  };

  /** Waiting to go out or going out: its time is what the user approved, so it can't be dragged. */
  const locked = (p: PlanItem) => p.post?.status === "scheduled" || p.post?.status === "posting";

  /** Pointer handlers for one card: a short press opens it, a drag moves it. */
  const handlers = (post: PlanItem) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ id: post.id, title: post.title, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: false, over: null });
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!drag || drag.id !== post.id) return;
      const moved = drag.moved || Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 5;
      setDrag({ ...drag, x: e.clientX, y: e.clientY, moved, over: moved ? slotAt(e.clientX, e.clientY) : null });
    },
    onPointerUp: () => {
      if (drag?.id !== post.id) return;
      if (!drag.moved) setOpen(post.id);
      else if (drag.over && !locked(post)) moveTo(post, drag.over);
      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
    // Keyboard: Enter or Space opens the editor, where day and time can be changed.
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setOpen(post.id);
      }
    },
  });

  const card = (p: PlanItem) => {
    const { h, m } = clock(p.time);
    const others = versions(p);
    return (
      <button
        key={p.id}
        type="button"
        {...handlers(p)}
        aria-label={`${p.title}, ${PLATFORM_META[p.platform].name}, ${p.day} ${hourLabel(h, m)}, ${STATUS_NAME[p.status]}. Press Enter to edit.`}
        className={cn(
          "flex w-full min-w-0 cursor-grab touch-none flex-col gap-1 rounded-xl bg-white px-2 py-1.5 text-left shadow-soft ring-1 ring-black/[0.06] transition-opacity active:cursor-grabbing",
          drag?.id === p.id && drag.moved && "opacity-40",
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <PlatformIcon platform={p.platform} size={9} mode="tile" />
          <span className="min-w-0 flex-1 truncate text-[10.5px] text-muted">{hourLabel(h, m)}</span>
          <span className={cn("size-1.5 shrink-0 rounded-full", STATUS_DOT[p.status])} title={STATUS_NAME[p.status]} />
        </span>
        <span className="line-clamp-2 text-[11.5px] leading-tight font-medium">{p.title}</span>
        {others.length > 0 && (
          <span className="flex items-center gap-1 text-[10px] text-faint">
            also on {others.map((o) => <PlatformIcon key={o} platform={o} size={8} />)}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className={cn("relative flex min-h-full flex-col p-3", drag?.moved && "cursor-grabbing select-none")}>
      <div className="mb-3 flex flex-wrap items-center gap-2 px-1">
        <button onClick={create} className="flex h-8 items-center gap-1.5 rounded-full bg-ink px-3 text-[12.5px] font-medium text-white">
          <Plus className="size-3.5" />
          Create post
        </button>
        <div className="flex items-center gap-1">
          {used.map((p) => {
            const on = !hidden.includes(p);
            return (
              <button
                key={p}
                onClick={() => setHidden((h) => (on ? [...h, p] : h.filter((x) => x !== p)))}
                aria-pressed={on}
                title={`${on ? "Hide" : "Show"} ${PLATFORM_META[p].name} posts`}
                className={cn("flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[12px] ring-1 transition-opacity", on ? "bg-white ring-line-2" : "opacity-45 ring-line")}
              >
                <PlatformIcon platform={p} size={12} />
                <span className="hidden sm:inline">{PLATFORM_META[p].name}</span>
                {!project.connected.includes(p) && <span className="text-[10.5px] text-faint">not linked</span>}
              </button>
            );
          })}
        </div>
        <span className="ml-auto text-[11.5px] text-faint">Drag to move · click to edit</span>
      </div>

      {!wide && (
        <div className="sticky -top-3 z-10 -mx-3 mb-2 grid grid-cols-7 gap-1 bg-white/95 px-3 py-2 backdrop-blur">
          {DAYS.map((d) => {
            const n = shown.filter((p) => p.day === d).length;
            const over = drag?.moved && sameSlot(drag.over, { day: d, h: null });
            return (
              <button
                key={d}
                data-slot={`${d}|`}
                onClick={() => setDay(d)}
                aria-pressed={d === day}
                className={cn("flex h-11 flex-col items-center justify-center rounded-xl text-[11.5px] transition-colors", d === day ? "bg-ink text-white" : "bg-surface text-ink-2 hover:bg-surface-2", over && "ring-2 ring-ink")}
              >
                <span className="font-medium">{d}</span>
                <span className={cn("text-[10px]", d === day ? "text-white/70" : "text-faint")}>{n || "·"}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="overflow-hidden rounded-2xl ring-1 ring-line">
        <div className="grid" style={{ gridTemplateColumns: `52px repeat(${days.length}, minmax(0, 1fr))` }}>
          {wide && (
            <>
              <span className="border-b border-line bg-surface" />
              {days.map((d) => (
                <span key={d} className="border-b border-l border-line bg-surface py-2 text-center text-[12px] font-medium">{d}</span>
              ))}
            </>
          )}
          {hours.map((h) => (
            <div key={h} className="contents">
              <span className="border-t border-line pt-1.5 pr-2 text-right text-[10.5px] text-faint first:border-t-0">{hourLabel(h, 0, true)}</span>
              {days.map((d) => {
                const over = drag?.moved && sameSlot(drag.over, { day: d, h });
                return (
                  <div key={d} data-slot={`${d}|${h}`} className={cn("flex min-h-[52px] flex-col gap-1 border-t border-l border-line p-1 transition-colors", over ? "bg-surface-2 ring-2 ring-ink ring-inset" : "bg-white")}>
                    {at(d, h).map(card)}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {drag?.moved && (
        <div className="pointer-events-none fixed z-[70] w-[200px] -translate-x-3 -translate-y-1/2 rounded-xl bg-white px-3 py-2 text-[12.5px] font-medium shadow-float ring-1 ring-ink/30" style={{ left: drag.x, top: drag.y }}>
          <span className="block truncate">{drag.title}</span>
          <span className="text-[10.5px] font-normal text-muted">{calendar.find((x) => x.id === drag.id && locked(x)) ? "Scheduled: cancel it to move it" : drag.over ? `Move to ${drag.over.day}${drag.over.h === null ? "" : `, ${hourLabel(drag.over.h, 0, true)}`}` : "Drop on a day or hour"}</span>
        </div>
      )}

      {undo && (
        <div role="status" className="sticky bottom-0 mt-3 flex items-center gap-3 rounded-2xl bg-ink px-4 py-2.5 text-[12.5px] text-white shadow-float">
          <span className="min-w-0 flex-1">{undo.text}</span>
          <button
            onClick={() => {
              updatePost(undo.id, { day: undo.day, time: undo.time });
              if (!wide) setDay(undo.day);
              setUndo(null);
            }}
            className="flex items-center gap-1 font-medium underline-offset-2 hover:underline"
          >
            <Undo2 className="size-3.5" />
            Undo
          </button>
        </div>
      )}

      {open && (
        <PostEditor
          postId={open}
          onClose={(saved) => {
            // A post made with "Create post" and left as it was is thrown away, not kept as an empty draft.
            const p = calendar.find((x) => x.id === fresh);
            if (p && !saved && open === fresh && p.title === "New post" && !p.caption && !p.group) editCalendar((cal) => cal.filter((x) => x.id !== p.id));
            setOpen(null);
            setFresh(null);
          }}
        />
      )}
    </div>
  );
}
