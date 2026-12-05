"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Wrench, FlaskConical, FileVideo, Wand2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { CRITIQUE, VIDEO } from "@/lib/mock-data";
import { fmt } from "./FakeVideo";

const KIND = {
  fix: { label: "Fix", icon: Wrench, color: "#EF4444", bg: "bg-red-50 text-red-600" },
  keep: { label: "Keep", icon: Check, color: "#19C29B", bg: "bg-mint/10 text-mint" },
  try: { label: "Try", icon: FlaskConical, color: "#5B5BF6", bg: "bg-accent-soft text-accent" },
};

function FileChip() {
  return (
    <div className="flex items-center gap-2 text-[12px] text-muted">
      <FileVideo className="size-3.5" />{CRITIQUE.file} · {fmt(CRITIQUE.duration)}
    </div>
  );
}

function Ring({ value, size = 92 }: { value: number; size?: number }) {
  const r = size / 2 - 7, c = 2 * Math.PI * r;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute -rotate-90">
        <defs><linearGradient id="cr-ring"><stop offset="0" stopColor="#5B5BF6" /><stop offset=".6" stopColor="#F25CA2" /><stop offset="1" stopColor="#FFB547" /></linearGradient></defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#F4F4F2" strokeWidth="7" />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="url(#cr-ring)" strokeWidth="7" strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - value / 100) }} transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }} />
      </svg>
      <div className="text-center">
        <div className="text-[26px] leading-none font-semibold tracking-tight">{value}</div>
        <div className="text-[10px] text-muted">/ 100</div>
      </div>
    </div>
  );
}

/* A — score ring + rubric bars */
export function CritiqueScore() {
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-line">
      <div className="flex items-center gap-4">
        <Ring value={CRITIQUE.score} />
        <div className="min-w-0">
          <div className="text-[15px] font-semibold tracking-tight">Good bones, weak opening</div>
          <div className="mt-0.5 text-[12.5px] text-muted">Predicted to do <span className="font-medium text-ink">2–3× better</span> with the hook and CTA fixed.</div>
          <div className="mt-2"><FileChip /></div>
        </div>
      </div>
      <div className="mt-4 space-y-2.5">
        {CRITIQUE.rubric.map((r, i) => (
          <div key={r.label}>
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="font-medium">{r.label}</span>
              <span className="font-mono text-[11px] text-muted">{r.score}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
              <motion.div initial={{ width: 0 }} animate={{ width: `${r.score}%` }} transition={{ delay: 0.15 + i * 0.08, duration: 0.7 }} className={cn("h-full rounded-full", r.score < 65 ? "bg-danger" : r.score < 80 ? "bg-amber" : "bg-mint")} />
            </div>
            <div className="mt-1 text-[11.5px] text-muted">{r.note}</div>
          </div>
        ))}
      </div>
      <button className="mt-4 flex h-8 items-center gap-1.5 rounded-full bg-ink px-3 text-[12px] font-medium text-white"><Wand2 className="size-3.5" />Apply fixes &amp; re‑cut</button>
    </div>
  );
}

/* B — notes pinned to the timeline */
export function CritiqueTimeline() {
  const [sel, setSel] = useState(0);
  const n = CRITIQUE.notes[sel];
  const K = KIND[n.kind];
  return (
    <div className="rounded-2xl bg-white p-3 ring-1 ring-line">
      <div className="mb-3 flex items-center justify-between">
        <FileChip />
        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11.5px] font-medium">{CRITIQUE.score}/100</span>
      </div>
      <div className="relative">
        <div className="flex h-16 gap-0.5 overflow-hidden rounded-xl">
          {Array.from({ length: 12 }).map((_, i) => {
            const s = VIDEO.scenes[i % VIDEO.scenes.length];
            return <div key={i} className="flex-1" style={{ background: `linear-gradient(${140 + i * 9}deg, ${s.bg[1]}, ${s.bg[2]})`, opacity: 0.8 }} />;
          })}
        </div>
        {/* retention curve over the strip */}
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-16 w-full">
          <path d="M0,4 C6,6 8,22 14,24 S30,26 40,27 S46,33 52,32 S80,33 100,36" fill="none" stroke="white" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
        </svg>
        {CRITIQUE.notes.map((x, i) => (
          <button
            key={i}
            onClick={() => setSel(i)}
            className="absolute -bottom-2 -translate-x-1/2"
            style={{ left: `${(x.t / CRITIQUE.duration) * 100}%` }}
            aria-label={`${KIND[x.kind].label} at ${fmt(x.t)}`}
          >
            <span className={cn("block size-4 rounded-full ring-2 ring-white transition-transform", i === sel && "scale-125")} style={{ background: KIND[x.kind].color }} />
          </button>
        ))}
      </div>
      <div className="mt-4 flex justify-between font-mono text-[10px] text-faint">
        <span>0:00</span><span>viewers left · white line</span><span>{fmt(CRITIQUE.duration)}</span>
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={sel} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="mt-2 flex gap-2.5 rounded-xl bg-surface p-3">
          <span className={cn("flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[11px] font-medium", K.bg)}><K.icon className="size-3" />{K.label}</span>
          <div>
            <div className="font-mono text-[11px] text-muted">{fmt(n.t)}</div>
            <div className="text-[13px] leading-snug">{n.text}</div>
          </div>
        </motion.div>
      </AnimatePresence>
      <div className="mt-2 flex gap-1">
        {CRITIQUE.notes.map((_, i) => <button key={i} onClick={() => setSel(i)} className={cn("h-1 flex-1 rounded-full", i === sel ? "bg-ink" : "bg-line-2")} aria-label={`Note ${i + 1}`} />)}
      </div>
    </div>
  );
}

/* C — report card: letter grades and keep / fix / try columns */
export function CritiqueReport() {
  const cols = (["keep", "fix", "try"] as const).map((k) => ({ k, items: CRITIQUE.notes.filter((n) => n.kind === k) }));
  return (
    <div className="rounded-2xl bg-white ring-1 ring-line">
      <div className="flex items-start justify-between border-b border-dashed border-line-2 p-4">
        <div>
          <div className="font-serif text-[26px] leading-none italic">Report card</div>
          <div className="mt-1.5"><FileChip /></div>
        </div>
        <div className="text-right">
          <div className="font-serif text-[40px] leading-none">B−</div>
          <div className="text-[11px] text-muted">{CRITIQUE.score}/100</div>
        </div>
      </div>
      <div className="grid grid-cols-5 border-b border-line">
        {CRITIQUE.rubric.map((r) => (
          <div key={r.label} className="border-r border-line px-2 py-2.5 text-center last:border-0">
            <div className="font-serif text-[22px] leading-none">{r.grade}</div>
            <div className="mt-1 truncate text-[10.5px] text-muted">{r.label.replace(/ \(.*\)/, "")}</div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-3 p-4">
        {cols.map(({ k, items }) => {
          const K = KIND[k];
          return (
            <div key={k}>
              <div className={cn("mb-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium", K.bg)}><K.icon className="size-3" />{K.label}</div>
              <ul className="space-y-2">
                {items.map((n) => (
                  <li key={n.t} className="text-[12px] leading-snug text-ink-2"><span className="font-mono text-[10.5px] text-faint">{fmt(n.t)} </span>{n.text}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export const CRITIQUE_VARIANTS = [CritiqueScore, CritiqueTimeline, CritiqueReport];
