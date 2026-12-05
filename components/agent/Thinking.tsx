"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, Brain } from "lucide-react";
import { cn } from "@/lib/cn";
import { ThinkingReasoning } from "@/components/vendor/aicss/thinking-reasoning/ThinkingReasoning";
import { Orb } from "@/components/vendor/aicss/orbs/Orb";

export type ThinkingProps = { steps: string[]; done: boolean; startedAt: number; endedAt?: number };

const secs = (p: ThinkingProps) => Math.max(1, Math.round(((p.endedAt ?? Date.now()) - p.startedAt) / 1000));

/* A — aicss folding trace: lines stream in, then fold to "Thought for Ns" */
export function ThinkingFold(p: ThinkingProps) {
  return <ThinkingReasoning steps={p.steps} thinking={!p.done} duration={p.done ? secs(p) : undefined} thinkingLabel="Thinking" />;
}

/* B — step chain: each thought is a checkpoint on a vertical rail */
export function ThinkingChain(p: ThinkingProps) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (p.done) {
      const t = setTimeout(() => setOpen(false), 900);
      return () => clearTimeout(t);
    }
  }, [p.done]);
  return (
    <div className="text-[13px]">
      <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-1.5 text-muted hover:text-ink">
        <Brain className="size-3.5" />
        {p.done ? <span>Reasoned in {secs(p)}s · {p.steps.length} steps</span> : <span className="shimmer-text">Working it out</span>}
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ol initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="mt-2 overflow-hidden">
            {p.steps.map((s, i) => {
              const live = !p.done && i === p.steps.length - 1;
              return (
                <motion.li key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="relative flex gap-2.5 pb-2.5 last:pb-0">
                  {i < p.steps.length - 1 && <span className="absolute top-5 bottom-0 left-[7px] w-px bg-line-2" />}
                  <span className={cn("relative mt-0.5 grid size-[15px] shrink-0 place-items-center rounded-full", live ? "bg-accent-soft" : "bg-ink text-white")}>
                    {live ? <span className="size-1.5 animate-pulse rounded-full bg-accent" /> : <Check className="size-2.5" strokeWidth={3} />}
                  </span>
                  <span className={cn("leading-snug", live ? "text-ink" : "text-muted")}>{s}</span>
                </motion.li>
              );
            })}
          </motion.ol>
        )}
      </AnimatePresence>
    </div>
  );
}

/* C — orb + rotating status line; only the latest thought is visible */
export function ThinkingOrb(p: ThinkingProps) {
  const [open, setOpen] = useState(false);
  const cur = p.steps[p.steps.length - 1];
  return (
    <div className="rounded-2xl bg-surface px-3 py-2.5 ring-1 ring-line">
      <button onClick={() => p.done && setOpen((v) => !v)} className="flex w-full items-center gap-2.5 text-left">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white ring-1 ring-line">
          {p.done ? <Check className="size-3.5 text-mint" strokeWidth={2.5} /> : <Orb variant="M2" size={18} />}
        </span>
        <div className="relative h-5 min-w-0 flex-1 overflow-hidden text-[13px]">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={p.done ? "done" : p.steps.length}
              initial={{ y: 14, opacity: 0, filter: "blur(4px)" }}
              animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
              exit={{ y: -14, opacity: 0, filter: "blur(4px)" }}
              transition={{ duration: 0.3 }}
              className={cn("truncate", p.done ? "text-muted" : "text-ink")}
            >
              {p.done ? `Thought for ${secs(p)}s` : cur}
            </motion.div>
          </AnimatePresence>
        </div>
        {p.done && <ChevronDown className={cn("size-3.5 text-muted transition-transform", open && "rotate-180")} />}
      </button>
      {!p.done && (
        <div className="mt-2 flex gap-1 pl-[38px]">
          {[0, 1, 2].map((i) => <span key={i} className={cn("h-0.5 flex-1 rounded-full transition-colors duration-500", i < p.steps.length ? "bg-accent" : "bg-line-2")} />)}
        </div>
      )}
      <AnimatePresence>
        {open && (
          <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden pl-[38px] text-[12.5px] text-muted">
            {p.steps.map((s, i) => <li key={i} className="pt-1.5">{s}</li>)}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

/* D — inline shimmer pill; quiet, takes one line */
export function ThinkingPill(p: ThinkingProps) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        onClick={() => setOpen((v) => !v)}
        className={cn("relative inline-flex max-w-full items-center gap-2 overflow-hidden rounded-full py-1 pr-3 pl-1 text-[12.5px] ring-1 transition-colors", p.done ? "bg-white text-muted ring-line hover:text-ink" : "bg-accent-soft/60 ring-accent/15")}
      >
        <span className={cn("grid size-5 place-items-center rounded-full", p.done ? "bg-surface-2" : "agent-gradient animate-spin-slow [animation-duration:2s]")}>
          <span className={cn("size-2 rounded-full", p.done ? "bg-faint" : "bg-white")} />
        </span>
        <span className={cn("truncate", !p.done && "shimmer-text")}>{p.done ? `Reasoned for ${secs(p)}s` : p.steps[p.steps.length - 1]}</span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-2 ml-3 border-l-2 border-line pl-3 text-[12.5px] leading-relaxed text-muted">
              {p.steps.map((s, i) => <p key={i} className="mb-1">{s}</p>)}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export const THINKING_VARIANTS = [ThinkingFold, ThinkingChain, ThinkingOrb, ThinkingPill];
