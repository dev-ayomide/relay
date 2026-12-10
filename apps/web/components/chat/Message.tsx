"use client";

import { motion } from "motion/react";
import { FileText, FileVideo, ThumbsUp, ThumbsDown, RotateCcw, AlertCircle, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { CopyButton } from "@/components/ui/CopyButton";
import { PublishCard } from "@/components/content/PublishCard";
import { RenderCard } from "@/components/content/RenderCard";
import { ReviewCard } from "@/components/content/ReviewCard";
import { InsightsCard } from "@/components/content/InsightsCard";
import { BriefCard, DraftCard } from "@/components/content/DraftCard";
import { MediaCard } from "@/components/content/MediaCard";
import { AssetsCard } from "@/components/content/AssetsCard";
import { SourceCard } from "@/components/content/SourceCard";
import { RepliesCard } from "@/components/content/RepliesCard";
import { SendReplyCard } from "@/components/content/SendReplyCard";
import type { Msg } from "@/lib/types";
import { handleFor, useStore } from "@/lib/store";
import { ThinkingFold } from "@/components/agent/Thinking";
import { ToolRows } from "@/components/agent/ToolCalls";
import { ConnectCards } from "@/components/onboarding/Connect";
import { NicheMasonry, SourceStrip } from "@/components/content/Niche";
import { VideoPhone } from "@/components/content/Video";
import { CritiqueScore } from "@/components/content/Critique";
import { PlanBoard, PostedSummary } from "@/components/content/Plan";
import { AgentRuns } from "@/components/vendor/aicss/agent-runs/AgentRuns";
import { ApprovalQuestions } from "@/components/vendor/aicss/approval-card/ApprovalQuestions";

/** Tiny markdown: **bold** only. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return <>{parts.map((p, i) => (p.startsWith("**") ? <strong key={i} className="font-semibold">{p.slice(2, -2)}</strong> : p))}</>;
}


function Actions({ text }: { text: string }) {
  const b = "grid size-6 place-items-center rounded-md text-faint transition-colors hover:bg-surface-2 hover:text-ink";
  return (
    <div className="mt-1 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
      <CopyButton text={text} className={b} />
      <button className={b} aria-label="Good response"><ThumbsUp className="size-3" /></button>
      <button className={b} aria-label="Bad response"><ThumbsDown className="size-3" /></button>
      <button className={b} aria-label="Retry"><RotateCcw className="size-3" /></button>
    </div>
  );
}


/** "Saved to …" line under a card, with a button that opens the matching Studio tab. */
function CardFooter({ label, action, onClick, bare }: { label: string; action: string; onClick: () => void; bare?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-2 text-[12px] text-muted", bare ? "mt-1.5 px-0.5" : "border-t border-line px-3 py-2")}>
      <span className="min-w-0 truncate">{label}</span>
      <button onClick={onClick} className="flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 font-medium text-ink ring-1 ring-line hover:bg-surface">
        {action}
        <ArrowUpRight className="size-3" />
      </button>
    </div>
  );
}

export function Message({ m }: { m: Msg }) {
  const { connected, connect, approve, focus, retry, chat, openStudio, state, send } = useStore();
  const enter = { initial: { opacity: 0, y: 8, filter: "blur(4px)" }, animate: { opacity: 1, y: 0, filter: "blur(0px)" }, transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] as const } };

  switch (m.kind) {
    case "user":
      return (
        <motion.div {...enter} className="flex flex-col items-end gap-1.5">
          {m.attachment?.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={m.attachment.imageUrl} alt={m.attachment.name} className="max-h-48 max-w-[60%] rounded-2xl object-cover ring-1 ring-line" />
          ) : m.attachment && (
            <div className="flex items-center gap-2.5 rounded-2xl bg-white p-1.5 pr-3 ring-1 ring-line">
              <span className="grid size-9 place-items-center rounded-xl bg-ink text-white">{m.attachment.file ? <FileText className="size-4" /> : <FileVideo className="size-4" />}</span>
              <div>
                <div className="text-[12.5px] font-medium">{m.attachment.name}</div>
                <div className="text-[11px] text-muted">{[m.attachment.duration, m.attachment.size].filter(Boolean).join(" · ")}</div>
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
          <Actions text={m.text} />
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
              <CopyButton text={it} className="opacity-0 group-hover:opacity-100 focus:opacity-100" />
            </motion.div>
          ))}
          {m.library && <CardFooter label="Saved to Hooks" action="Open Hooks" onClick={() => openStudio("copy")} />}
        </motion.div>
      );
    case "thinking":
      return (
        <motion.div {...enter}>
          <ThinkingFold steps={m.steps} done={m.done} startedAt={m.startedAt} endedAt={m.endedAt} />
        </motion.div>
      );
    case "tools":
      return (
        <motion.div {...enter}>
          <ToolRows calls={m.calls} onFocus={focus} />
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
          <ConnectCards connected={connected} onConnect={connect} />
        </motion.div>
      );
    case "niche":
      return (
        <motion.div {...enter}>
          {m.patterns?.length ? (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {m.patterns.map((p) => (
                <span key={p.name} title={p.why} className="rounded-full bg-accent-soft px-2.5 py-1 text-[11.5px] text-accent">
                  {p.name} <span className="opacity-60">· {Math.round(p.share)}%</span>
                </span>
              ))}
            </div>
          ) : null}
          {m.sources?.length ? <SourceStrip sources={m.sources} /> : null}
          <NicheMasonry posts={m.posts} />
          {m.posts && <CardFooter label={`${m.posts.length} posts · saved to Research`} action="Open Research" onClick={() => openStudio("research")} bare />}
        </motion.div>
      );
    case "plan":
      return (
        <motion.div {...enter}>
          <PlanBoard items={m.items} readOnly={!!m.items} />
          {m.items && <CardFooter label="This week is in your calendar" action="Edit in calendar" onClick={() => openStudio("calendar")} bare />}
        </motion.div>
      );
    case "video":
      return (
        <motion.div {...enter}>
          <VideoPhone />
        </motion.div>
      );
    case "critique":
      return (
        <motion.div {...enter}>
          <CritiqueScore />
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
    case "error":
      return (
        <motion.div {...enter} role="alert" className="flex items-start gap-2.5 rounded-2xl bg-danger-soft px-3.5 py-3 text-[13.5px] text-danger-ink ring-1 ring-danger-line">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <div className="flex-1">{m.text}</div>
          {m.retryable && (
            <button onClick={() => retry(m.id)} disabled={chat.busy} className="flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[12px] font-medium text-ink ring-1 ring-danger-line hover:bg-surface disabled:opacity-50">
              <RotateCcw className="size-3" />
              Retry
            </button>
          )}
        </motion.div>
      );
    case "render":
      return (
        <motion.div {...enter}>
          <RenderCard video={m.video} />
        </motion.div>
      );
    case "media":
      return (
        <motion.div {...enter}>
          <MediaCard set={m.set} />
        </motion.div>
      );
    case "source":
      return (
        <motion.div {...enter}>
          <SourceCard source={m.source} />
        </motion.div>
      );
    case "assets":
      return (
        <motion.div {...enter}>
          <AssetsCard assets={m.assets} note={m.note} />
        </motion.div>
      );
    case "review":
      return (
        <motion.div {...enter}>
          <ReviewCard review={m.review} />
        </motion.div>
      );
    case "brief":
      return (
        <motion.div {...enter}>
          <BriefCard brief={m.brief} />
        </motion.div>
      );
    case "drafts":
      return (
        <motion.div {...enter}>
          <DraftCard draft={m.draft} onAction={chat?.busy ? undefined : send} />
          <CardFooter bare label="Hooks saved to Hooks" action="Open Hooks" onClick={() => openStudio("copy")} />
        </motion.div>
      );
    case "insights":
      return (
        <motion.div {...enter}>
          <InsightsCard insights={m.insights} />
        </motion.div>
      );
    case "publish":
      return (
        <motion.div {...enter}>
          <PublishCard m={m} handle={handleFor(state.social, m.input.platform)} onAnswer={(a) => m.approvalId && approve(m.approvalId, a)} />
        </motion.div>
      );
    case "replies":
      return (
        <motion.div {...enter}>
          <RepliesCard replies={m.replies} />
        </motion.div>
      );
    case "send_reply":
      return (
        <motion.div {...enter}>
          <SendReplyCard m={m} handle={handleFor(state.social, m.input.platform)} comments={commentsIn(chat?.messages ?? [])} onAnswer={(a) => m.approvalId && approve(m.approvalId, a)} />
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

/** Every comment the chat's reply cards showed, by id, so an approval card can show what it answers. */
function commentsIn(messages: Msg[]) {
  const out = new Map<string, { author: string; text: string }>();
  for (const x of messages) if (x.kind === "replies") for (const d of x.replies.drafts) out.set(d.id, { author: d.author, text: d.text });
  return out;
}
