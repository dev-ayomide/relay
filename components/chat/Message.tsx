"use client";

import { motion } from "motion/react";
import { FileVideo, Copy, ThumbsUp, ThumbsDown, RotateCcw } from "lucide-react";
import type { Msg } from "@/lib/types";
import { useStore } from "@/lib/store";
import { Slot } from "@/components/lab/Slot";
import { THINKING_VARIANTS } from "@/components/agent/Thinking";
import { TOOL_VARIANTS } from "@/components/agent/ToolCalls";
import { CONNECT_VARIANTS } from "@/components/onboarding/Connect";
import { NICHE_VARIANTS } from "@/components/content/Niche";
import { VIDEO_VARIANTS } from "@/components/content/Video";
import { CRITIQUE_VARIANTS } from "@/components/content/Critique";
import { PlanBoard, PostedSummary } from "@/components/content/Plan";
import { AgentRuns } from "@/components/vendor/aicss/agent-runs/AgentRuns";
import { ApprovalQuestions } from "@/components/vendor/aicss/approval-card/ApprovalQuestions";

/** Tiny markdown: **bold** only. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return <>{parts.map((p, i) => (p.startsWith("**") ? <strong key={i} className="font-semibold">{p.slice(2, -2)}</strong> : p))}</>;
}

function Actions() {
  const b = "grid size-6 place-items-center rounded-md text-faint transition-colors hover:bg-surface-2 hover:text-ink";
  return (
    <div className="mt-1 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
      <button className={b} aria-label="Copy"><Copy className="size-3" /></button>
      <button className={b} aria-label="Good response"><ThumbsUp className="size-3" /></button>
      <button className={b} aria-label="Bad response"><ThumbsDown className="size-3" /></button>
      <button className={b} aria-label="Retry"><RotateCcw className="size-3" /></button>
    </div>
  );
}

export function Message({ m }: { m: Msg }) {
  const { project, connect, approve, focus } = useStore();
  const enter = { initial: { opacity: 0, y: 8, filter: "blur(4px)" }, animate: { opacity: 1, y: 0, filter: "blur(0px)" }, transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] as const } };

  switch (m.kind) {
    case "user":
      return (
        <motion.div {...enter} className="flex flex-col items-end gap-1.5">
          {m.attachment && (
            <div className="flex items-center gap-2.5 rounded-2xl bg-white p-1.5 pr-3 ring-1 ring-line">
              <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-[#2B1B1B] to-[#FF6B3D] text-white"><FileVideo className="size-4" /></span>
              <div>
                <div className="text-[12.5px] font-medium">{m.attachment.name}</div>
                <div className="text-[11px] text-muted">{m.attachment.duration} · {m.attachment.size}</div>
              </div>
            </div>
          )}
          <div className="max-w-[85%] rounded-[18px] rounded-br-md bg-surface-2 px-3.5 py-2 text-[14px]">{m.text}</div>
        </motion.div>
      );
    case "text":
      return (
        <motion.div {...enter} className="group text-[14px] leading-relaxed text-ink">
          <Rich text={m.text} />
          <Actions />
        </motion.div>
      );
    case "list":
      return (
        <motion.div {...enter} className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
          <div className="border-b border-line px-3 py-2 text-[11.5px] text-muted">{m.title}</div>
          {m.items.map((it, i) => (
            <motion.div key={it} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.06 }} className="group flex items-center gap-3 border-b border-line px-3 py-2.5 text-[13.5px] last:border-0 hover:bg-surface">
              <span className="w-4 font-mono text-[11px] text-faint">{i + 1}</span>
              <span className="flex-1">{it}</span>
              <button className="text-faint opacity-0 transition-opacity group-hover:opacity-100 hover:text-ink" aria-label="Copy"><Copy className="size-3.5" /></button>
            </motion.div>
          ))}
        </motion.div>
      );
    case "thinking":
      return (
        <motion.div {...enter}>
          <Slot id="thinking" variants={THINKING_VARIANTS} props={{ steps: m.steps, done: m.done, startedAt: m.startedAt, endedAt: m.endedAt }} />
        </motion.div>
      );
    case "tools":
      return (
        <motion.div {...enter}>
          <Slot id="toolCall" variants={TOOL_VARIANTS} props={{ calls: m.calls, onFocus: focus }} />
        </motion.div>
      );
    case "runs":
      return (
        <motion.div {...enter}>
          <AgentRuns runs={m.runs} label="Sub‑agents" />
        </motion.div>
      );
    case "connect":
      return (
        <motion.div {...enter}>
          <Slot id="connect" variants={CONNECT_VARIANTS} props={{ connected: project.connected, onConnect: connect }} />
        </motion.div>
      );
    case "niche":
      return (
        <motion.div {...enter}>
          <Slot id="niche" variants={NICHE_VARIANTS} props={{}} />
        </motion.div>
      );
    case "plan":
      return (
        <motion.div {...enter}>
          <PlanBoard />
        </motion.div>
      );
    case "video":
      return (
        <motion.div {...enter}>
          <Slot id="video" variants={VIDEO_VARIANTS} props={{}} />
        </motion.div>
      );
    case "critique":
      return (
        <motion.div {...enter}>
          <Slot id="critique" variants={CRITIQUE_VARIANTS} props={{}} />
        </motion.div>
      );
    case "approval":
      return (
        <motion.div {...enter}>
          {m.answered ? (
            <div className="text-[12.5px] text-muted">You chose <span className="font-medium text-ink">{m.answered}</span>.</div>
          ) : (
            <ApprovalQuestions
              title="Before I post"
              approveLabel="Go"
              rejectLabel="Not yet"
              questions={[
                { id: "when", prompt: "When should this go out?", options: ["Now, everywhere", "Monday 8:30 (best time)", "Let me pick"] },
                { id: "caption", prompt: "Caption tone?", options: ["Dry & witty", "Straight & useful", "Ask a question"] },
              ]}
              onApprove={(a) => approve(m.id, a.when?.startsWith("Now") ? "Now, everywhere" : a.when ?? "Monday 8:30")}
              onReject={() => approve(m.id, "Not yet")}
            />
          )}
        </motion.div>
      );
    case "posted":
      return (
        <motion.div {...enter}>
          <PostedSummary />
        </motion.div>
      );
  }
}
