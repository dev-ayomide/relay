"use client";

import { motion } from "motion/react";
import { FileVideo, Wand2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { CRITIQUE } from "@/lib/mock-data";
import { fmt } from "./FakeVideo";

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
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#F4F4F2" strokeWidth="7" />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#0B0B0C" strokeWidth="7" strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - value / 100) }} transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }} />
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

