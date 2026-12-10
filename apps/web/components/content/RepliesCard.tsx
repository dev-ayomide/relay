"use client";

import { AlertTriangle, ArrowUpRight, CornerDownRight, MessageCircle } from "lucide-react";
import type { ReplyOutput } from "@relay/shared/replies";
import { PlatformIcon } from "@/components/icons/brands";

/**
 * Comments worth answering, each with the reply Relay drafted. Nothing is sent from here: the user
 * says which to send (or what to change) in the chat, and send_reply asks for approval.
 */
export function RepliesCard({ replies }: { replies: ReplyOutput }) {
  const skipped = Object.entries(replies.skipped);
  const failed = replies.sources.filter((s) => s.error);
  return (
    <div data-card="replies" className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <div className="flex items-center gap-1.5 border-b border-line px-3 py-2 text-[11.5px] text-muted">
        <MessageCircle className="size-3.5" />
        <span>{replies.drafts.length ? `${replies.drafts.length} worth answering` : "Nothing to answer"}</span>
        <span className="ml-auto">{replies.sources.filter((s) => !s.error).map((s) => `${s.comments} on ${s.platform}`).join(" · ")}</span>
      </div>

      {replies.drafts.length > 0 ? (
        <ul className="divide-y divide-line">
          {replies.drafts.map((d) => (
            <li key={d.id} className="px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
                <PlatformIcon platform={d.platform} size={9} mode="tile" />
                <span className="font-medium text-ink-2">@{d.author}</span>
                {d.post && <span className="min-w-0 truncate">· on “{d.post}”</span>}
                {d.postUrl?.startsWith("https://") && (
                  <a href={d.postUrl} target="_blank" rel="noopener noreferrer" aria-label="Open the post" className="ml-auto shrink-0 hover:text-ink"><ArrowUpRight className="size-3" /></a>
                )}
              </div>
              <p className="mt-1 text-[13px] leading-snug">{d.text}</p>
              <div className="mt-1.5 flex items-start gap-1.5 rounded-xl bg-surface px-2.5 py-1.5">
                <CornerDownRight className="mt-0.5 size-3.5 shrink-0 text-muted" />
                <div className="min-w-0">
                  <p className="text-[13px] leading-snug">{d.reply}</p>
                  <p className="mt-0.5 text-[11px] text-faint">{d.why}</p>
                </div>
              </div>
              {d.flags && (
                <p className="mt-1 flex items-center gap-1 text-[11.5px] text-amber-ink"><AlertTriangle className="size-3" />Needs a fix: {d.flags.join(", ")}</p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-3 py-2.5 text-[12.5px] text-muted">{replies.note ?? "No comments need an answer right now."}</p>
      )}

      {(skipped.length > 0 || failed.length > 0) && (
        <div className="space-y-0.5 border-t border-line px-3 py-2 text-[11.5px] text-muted">
          {skipped.length > 0 && <p>Left alone: {skipped.map(([why, n]) => `${n} ${why}`).join(" · ")}</p>}
          {failed.map((s) => (
            <p key={s.platform}>{s.platform === "tiktok" ? "TikTok" : s.platform}: {s.error}</p>
          ))}
        </div>
      )}
      {replies.drafts.length > 0 && <p className="border-t border-line px-3 py-2 text-[11.5px] text-faint">Nothing is sent until you approve. Say which to send, or what to change.</p>}
    </div>
  );
}
