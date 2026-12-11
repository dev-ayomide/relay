"use client";

import { AlertCircle, ArrowUpRight, Ban, CalendarClock, Check, Globe, Loader2, Lock } from "lucide-react";
import { cn } from "@/lib/cn";
import type { Msg } from "@/lib/types";
import { PLATFORM_META, PlatformIcon } from "@/components/icons/brands";
import { SAMPLE_REEL_URL } from "@relay/shared/sample";
import { useRender } from "@/lib/client/use-render";
import { ReelMedia } from "./ReelMedia";
import { MediaThumb } from "./MediaCard";
import { isMediaSetId } from "@relay/shared/schemas";
import { useStore } from "@/lib/store";

/**
 * A real post. Asks for the go-ahead (nothing is sent before it), then shows the outcome. The
 * caption and visibility are what the agent proposed; to change them, say so in the chat.
 */
export function PublishCard({ m, handle, onAnswer }: { m: Extract<Msg, { kind: "publish" }>; handle: string; onAnswer: (answer: "approve" | "deny") => void }) {
  const { platform, caption, visibility } = m.input;
  const tiktok = platform === "tiktok";
  const draft = (platform === "facebook" && visibility !== "public") || tiktok;
  const name = PLATFORM_META[platform].name;
  const { state } = useStore();
  const later = m.input.at ? whenLabel(m.input.at, state.me?.workspace.timezone) : null;
  return (
    <div data-card="publish" className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-[12px]">
        <PlatformIcon platform={platform} size={11} mode="tile" />
        <span className="shrink-0 font-medium">{name}</span>
        <span className="min-w-0 truncate text-muted">· {handle}</span>
      </div>
      <div className="flex gap-3 p-3">
        <PostMedia jobId={m.input.jobId} />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] leading-snug">{caption}</p>
          <span className={cn("mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] whitespace-nowrap", draft ? "bg-surface-2 text-ink-2" : "bg-accent-soft text-accent")}>
            {draft ? <Lock className="size-3" /> : <Globe className="size-3" />}
            {tiktok ? "Only me" : draft ? "Private draft" : "Public post"}
          </span>
          {later && (
            <span className="mt-2 ml-1.5 inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] whitespace-nowrap text-accent">
              <CalendarClock className="size-3" />
              {later}
            </span>
          )}
          <p className="mt-1.5 text-[11.5px] leading-snug text-faint">
            {tiktok ? "Only you can see it. Comments, Duet and Stitch are off." : draft ? "Only Page admins can see it." : "Visible to everyone who follows the account."}{m.input.jobId ? "" : " (Sample reel: nothing was made in this chat.)"}
          </p>
        </div>
      </div>
      <div className="border-t border-line px-3 py-2.5 text-[12.5px]">
        {m.state === "asking" && (
          // The note takes what's left and wraps above the buttons on a narrow dock; buttons never wrap.
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="min-w-[140px] flex-1 text-[12px] leading-snug text-muted">
              {tiktok ? (
                <>By posting, you agree to TikTok’s <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noopener noreferrer" className="underline">Music Usage Confirmation</a>. It can take a few minutes to appear.</>
              ) : (
                later ? "Approving schedules exactly this caption for this time. It goes out even with the app closed." : "Nothing is posted until you approve."
              )}
            </span>
            <div className="ml-auto flex shrink-0 gap-2">
              <button onClick={() => onAnswer("deny")} className="h-8 rounded-full px-3 whitespace-nowrap text-ink-2 ring-1 ring-line transition-colors hover:bg-surface hover:text-ink">Don’t post</button>
              <button onClick={() => onAnswer("approve")} className="h-8 rounded-full bg-ink px-3.5 font-medium whitespace-nowrap text-white transition-opacity hover:opacity-90">{later ? `Schedule for ${later}` : tiktok ? "Post privately" : draft ? "Save draft" : `Post to ${name}`}</button>
            </div>
          </div>
        )}
        {(m.state === "checking" || m.state === "posting") && (
          <span className="flex items-center gap-1.5 text-muted"><Loader2 className="size-3.5 animate-spin" />{m.state === "checking" ? "Checking the account…" : later ? "Scheduling…" : draft ? "Uploading and saving the draft…" : "Uploading and posting…"}</span>
        )}
        {m.state === "done" && m.result && (
          <span className="flex items-center gap-1.5">
            {m.result.status === "scheduled" ? <CalendarClock className="size-4 text-accent" /> : <span className="grid size-4 place-items-center rounded-full bg-mint text-white"><Check className="size-2.5" strokeWidth={3} /></span>}
            {m.result.status === "scheduled" ? `Scheduled for ${later ?? "later"} on ${handle}. Cancel or post it now from the calendar.` : tiktok && m.result.status === "draft" ? `Posted privately on ${handle}` : m.result.status === "draft" ? `Saved as a private draft on ${handle}` : m.result.status === "published" ? `Live on ${handle}` : "Uploaded; Facebook is still processing it"}
            {m.result.url && (
              <a href={m.result.url} target="_blank" rel="noopener noreferrer" className="ml-auto flex items-center gap-1 font-medium text-ink hover:underline">Open<ArrowUpRight className="size-3" /></a>
            )}
          </span>
        )}
        {m.state === "declined" && <span className="flex items-center gap-1.5 text-muted"><Ban className="size-3.5" />{m.byUser ? "Not posted. You chose not to post it." : `Not posted.${m.reason ? ` ${m.reason}` : ""}`}</span>}
        {m.state === "failed" && <span role="alert" className="flex items-start gap-1.5 text-danger-ink"><AlertCircle className="mt-0.5 size-3.5 shrink-0" />{m.reason ?? "Posting failed."}</span>}
      </div>
    </div>
  );
}

/** What will be posted: a carousel or image from this chat, or a video. */
function PostMedia({ jobId }: { jobId?: string }) {
  const { chat } = useStore();
  const set = jobId && isMediaSetId(jobId) ? chat?.messages.find((x): x is Extract<Msg, { kind: "media" }> => x.kind === "media" && x.set.id === jobId)?.set : undefined;
  if (jobId && isMediaSetId(jobId)) {
    return set ? <MediaThumb urls={set.slides.map((s) => s.url)} className="w-[120px] shrink-0" /> : <div className="grid aspect-[4/5] w-[72px] shrink-0 place-items-center rounded-lg bg-surface-2 text-[10px] text-muted">Photos</div>;
  }
  return <PostVideo jobId={jobId} />;
}

/** The video that will be posted: the chat's render, or the sample reel when none was made. */
function PostVideo({ jobId }: { jobId?: string }) {
  const r = useRender(jobId);
  const cls = "aspect-[9/16] w-[72px] shrink-0 overflow-hidden rounded-lg";
  if (!jobId) return <video src={SAMPLE_REEL_URL} muted loop autoPlay playsInline className={`${cls} bg-surface-2 object-cover`} aria-label="The video to post" />;
  return (
    <div className={cls} aria-label="The video to post">
      <ReelMedia r={r} note={false} />
    </div>
  );
}

/** "Mon 14 Dec, 6:00 pm" in the user's time zone. */
function whenLabel(iso: string, tz?: string) {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
}
