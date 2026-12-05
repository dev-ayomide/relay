"use client";

import { ThinkingReasoning } from "@/components/vendor/aicss/thinking-reasoning/ThinkingReasoning";

export type ThinkingProps = { steps: string[]; done: boolean; startedAt: number; endedAt?: number };

const secs = (p: ThinkingProps) => Math.max(1, Math.round(((p.endedAt ?? Date.now()) - p.startedAt) / 1000));

/* A — aicss folding trace: lines stream in, then fold to "Thought for Ns" */
export function ThinkingFold(p: ThinkingProps) {
  // The trace spans the whole turn (tools included), so it says "worked", not "thought".
  return <ThinkingReasoning steps={p.steps} thinking={!p.done} label={p.done ? `Worked for ${secs(p)}s · ${p.steps.length} step${p.steps.length > 1 ? "s" : ""}` : undefined} thinkingLabel="Working" />;
}

