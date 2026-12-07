"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { GripVertical, Clock, TrendingUp, Eye, Heart } from "lucide-react";
import { cn } from "@/lib/cn";
import { PLAN, PLAN_DAYS, type PlanItem } from "@/lib/mock-data";
import { PlatformIcon, PLATFORM_META } from "@/components/icons/brands";

/**
 * The week as columns. `items` defaults to the sample week. In the chat it's a read-only snapshot
 * (`readOnly`): the editable calendar lives in the Studio panel, so there's one source of truth.
 */
export function PlanBoard({ items: initialItems = PLAN, readOnly }: { items?: PlanItem[]; readOnly?: boolean }) {
  const [items, setItems] = useState<PlanItem[]>(initialItems);
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="thin-scroll -mx-1 overflow-x-auto px-1 pb-2">
      <div className="flex gap-2">
        {PLAN_DAYS.map((d) => {
          const list = items.filter((x) => x.day === d);
          return (
            <div
              key={d}
              onDragOver={(e) => { e.preventDefault(); setOver(d); }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                const idv = e.dataTransfer.getData("text/plain");
                setItems((xs) => xs.map((x) => (x.id === idv ? { ...x, day: d } : x)));
                setOver(null);
              }}
              className={cn("flex w-[136px] shrink-0 flex-col gap-1.5 rounded-2xl p-1.5 transition-colors", over === d ? "bg-accent-soft ring-1 ring-accent/30" : "bg-surface")}
            >
              <div className="flex items-center justify-between px-1.5 pt-0.5 text-[11.5px]">
                <span className="font-medium">{d}</span>
                <span className="text-faint">{list.length || ""}</span>
              </div>
              {list.map((x, i) => (
                <motion.div
                  key={x.id}
                  layout
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04 }}
                  draggable={!readOnly}
                  onDragStart={(e) => (e as unknown as React.DragEvent).dataTransfer.setData("text/plain", x.id)}
                  className={cn("group rounded-xl bg-white p-2 shadow-soft ring-1 ring-black/5", !readOnly && "cursor-grab active:cursor-grabbing")}
                >
                  <div className="flex items-center gap-1.5">
                    <PlatformIcon platform={x.platform} size={10} mode="tile" />
                    <span className="font-mono text-[10px] text-muted">{x.time}</span>
                    {!readOnly && <GripVertical className="ml-auto size-3 text-faint opacity-0 group-hover:opacity-100" />}
                  </div>
                  <div className="mt-1.5 text-[12px] leading-snug font-medium">{x.title}</div>
                  <div className="mt-1 flex items-center justify-between text-[10.5px] text-muted">
                    <span>{x.format}</span>
                    <span className={cn("size-1.5 rounded-full", x.status === "ready" ? "bg-mint" : "bg-line-2")} title={x.status} />
                  </div>
                </motion.div>
              ))}
              {list.length === 0 && <div className="grid h-16 place-items-center rounded-xl border border-dashed border-line-2 text-[10.5px] text-faint">Rest day</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PostedSummary() {
  const rows = (["tiktok", "instagram", "facebook"] as const).map((p, i) => ({ p, views: [12840, 4210, 860][i], likes: [1320, 388, 41][i] }));
  return (
    <div className="rounded-2xl bg-white p-3 ring-1 ring-line">
      <div className="mb-2 flex items-center gap-1.5 text-[12px] text-muted"><TrendingUp className="size-3.5 text-mint" />First hour · ahead of your average by <span className="font-medium text-ink">+38%</span></div>
      <div className="grid grid-cols-3 gap-2">
        {rows.map((r, i) => (
          <motion.div key={r.p} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08 }} className="rounded-xl bg-surface p-2.5">
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium"><PlatformIcon platform={r.p} size={11} />{PLATFORM_META[r.p].name}</div>
            <div className="mt-2 flex items-center gap-1 text-[17px] font-semibold tracking-tight tabular-nums"><Eye className="size-3.5 text-muted" /><Counter to={r.views} /></div>
            <div className="flex items-center gap-1 text-[11px] text-muted"><Heart className="size-3" /><Counter to={r.likes} /></div>
          </motion.div>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-1 text-[11px] text-faint"><Clock className="size-3" />I’ll check again in 6 hours and tell you what to repost.</div>
    </div>
  );
}

function Counter({ to }: { to: number }) {
  return (
    <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <motion.span>{to.toLocaleString()}</motion.span>
    </motion.span>
  );
}
