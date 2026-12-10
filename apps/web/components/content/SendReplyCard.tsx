"use client";

import { AlertCircle, Ban, Check, CornerDownRight, Loader2 } from "lucide-react";
import type { Msg } from "@/lib/types";
import { PLATFORM_META, PlatformIcon } from "@/components/icons/brands";

type Props = {
  m: Extract<Msg, { kind: "send_reply" }>;
  handle: string;
  /** The comments these answer, from the chat's reply cards, by comment id. */
  comments: Map<string, { author: string; text: string }>;
  onAnswer: (answer: "approve" | "deny") => void;
};

/** Public answers to comments. Asks first (nothing is sent before it), then shows what went out. */
export function SendReplyCard({ m, handle, comments, onAnswer }: Props) {
  const name = PLATFORM_META[m.input.platform].name;
  const n = m.input.replies.length;
  const result = new Map(m.result?.results.map((r) => [r.commentId, r]));
  return (
    <div data-card="send_reply" className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-[12px]">
        <PlatformIcon platform={m.input.platform} size={11} mode="tile" />
        <span className="shrink-0 font-medium">{n === 1 ? "1 reply" : `${n} replies`} on {name}</span>
        <span className="min-w-0 truncate text-muted">· as {handle}</span>
      </div>
      <ul className="divide-y divide-line">
        {m.input.replies.map((r) => {
          const c = comments.get(r.commentId);
          const sent = result.get(r.commentId);
          return (
            <li key={r.commentId} className="px-3 py-2">
              {c ? (
                <p className="text-[12px] leading-snug text-muted"><span className="font-medium text-ink-2">@{c.author}</span> {c.text}</p>
              ) : (
                <p className="text-[11.5px] text-faint">A comment not shown in this chat</p>
              )}
              <p className="mt-1 flex items-start gap-1.5 text-[13px] leading-snug">
                <CornerDownRight className="mt-0.5 size-3.5 shrink-0 text-muted" />
                <span className="min-w-0 flex-1">{r.text}</span>
                {sent && (sent.ok ? <Check className="mt-0.5 size-3.5 shrink-0 text-mint" /> : <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-danger-ink" aria-label={sent.error} />)}
              </p>
              {sent && !sent.ok && <p className="mt-0.5 pl-5 text-[11.5px] text-danger-ink">{sent.error}</p>}
            </li>
          );
        })}
      </ul>
      <div className="border-t border-line px-3 py-2.5 text-[12.5px]">
        {m.state === "asking" && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="min-w-[140px] flex-1 text-[12px] leading-snug text-muted">Public, under each comment. Nothing is sent until you approve.</span>
            <div className="ml-auto flex shrink-0 gap-2">
              <button onClick={() => onAnswer("deny")} className="h-8 rounded-full px-3 whitespace-nowrap text-ink-2 ring-1 ring-line transition-colors hover:bg-surface hover:text-ink">Don’t send</button>
              <button onClick={() => onAnswer("approve")} className="h-8 rounded-full bg-ink px-3.5 font-medium whitespace-nowrap text-white transition-opacity hover:opacity-90">{n === 1 ? "Send reply" : `Send ${n} replies`}</button>
            </div>
          </div>
        )}
        {(m.state === "checking" || m.state === "posting") && (
          <span className="flex items-center gap-1.5 text-muted"><Loader2 className="size-3.5 animate-spin" />{m.state === "checking" ? "Checking the account…" : "Sending…"}</span>
        )}
        {m.state === "done" && m.result && (
          <span className="flex items-center gap-1.5">
            <span className="grid size-4 place-items-center rounded-full bg-mint text-white"><Check className="size-2.5" strokeWidth={3} /></span>
            {m.result.sent === n ? `Sent on ${handle}` : `${m.result.sent} of ${n} sent on ${handle}`}
          </span>
        )}
        {m.state === "declined" && <span className="flex items-center gap-1.5 text-muted"><Ban className="size-3.5" />{m.byUser ? "Not sent. You chose not to send them." : `Not sent.${m.reason ? ` ${m.reason}` : ""}`}</span>}
        {m.state === "failed" && <span role="alert" className="flex items-start gap-1.5 text-danger-ink"><AlertCircle className="mt-0.5 size-3.5 shrink-0" />{m.reason ?? "Sending failed."}</span>}
      </div>
    </div>
  );
}
