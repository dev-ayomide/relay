import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { canvasNode, runOnNode } from "../canvas";
import { SAMPLE_REEL_URL } from "../sample";
import type { ToolContext } from "./context";
import { env } from "@/lib/env";
import { fetchOrThrow, RelayError } from "@/lib/errors";
import { publishFacebookReel, publishInstagramReel, type PublishResult } from "@/lib/social/meta";
import { getRender } from "@/lib/media/deapi";
import { getStory, storySeconds, waitForReel } from "@/lib/video/make-story";
import { freshTikTok, publishTikTok } from "@/lib/social/tiktok";
import { isStoryId } from "@/lib/video/story";

/**
 * publish: post a video Relay made as a Reel on a linked Facebook Page or Instagram account, or to
 * TikTok (always private while the TikTok app is unaudited).
 * Always behind the user's approval (see `publishApproval`), signed so it can't be forged.
 * The video is identified by its render's jobId; its URL is fetched fresh at posting time.
 * With no video in the chat, the sample reel is posted instead.
 */

export const publishInput = z.object({
  platform: z.enum(["facebook", "instagram", "tiktok"]),
  jobId: z.string().optional().describe("The video to post: the jobId make_video returned. Omit only when no video was made."),
  caption: z.string().min(1).max(2200).describe("The post caption, in the brand's voice"),
  visibility: z
    .enum(["private", "public"])
    .default("private")
    .describe("Facebook: 'private' saves an unpublished draft only Page admins see. Use 'public' only when the user explicitly asks to publish publicly. Instagram posts are always public; TikTok posts are always private (only the creator sees them)."),
});
export type PublishInput = z.infer<typeof publishInput>;

const LABEL = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok" } as const;

export const publish = ({ writer, accounts, origin }: ToolContext) =>
  tool({
    description:
      "Post a video Relay made (pass its jobId) as a Reel on a linked Facebook Page or Instagram account, or privately to TikTok. One call per platform. " +
      "The user is always asked to approve first.",
    inputSchema: publishInput,
    execute: async ({ platform, jobId, caption, visibility }, { toolCallId, abortSignal }) => {
      const draft = (platform === "facebook" && visibility === "private") || platform === "tiktok";
      const node = canvasNode(writer, { action: "publish", title: `${draft ? "Save draft on" : "Post to"} ${LABEL[platform]}`, call: toolCallId });
      node.start("Getting the video");

      return runOnNode(node, async () => {
        const videoUrl = await videoUrlFor(jobId, origin, abortSignal);
        let result: PublishResult;
        if (platform === "facebook") {
          const a = accounts.facebook;
          if (!a) throw new RelayError("not_configured", "No Facebook Page is linked.", { retryable: false });
          const video = await fetchOrThrow("the video host", videoUrl, { timeoutMs: 60_000, signal: abortSignal }).then((r) => r.arrayBuffer());
          result = await publishFacebookReel({ pageId: a.pageId, token: a.token, video, description: caption, draft, onStep: node.step, signal: abortSignal });
        } else if (platform === "tiktok") {
          const a = accounts.tiktok;
          if (!a) throw new RelayError("not_configured", "No TikTok account is linked.", { retryable: false });
          const { account } = await freshTikTok(a, abortSignal);
          const video = await fetchOrThrow("the video host", videoUrl, { timeoutMs: 60_000, signal: abortSignal }).then((r) => r.arrayBuffer());
          const seconds = jobId && isStoryId(jobId) ? await getStory(jobId).then((s) => (s ? storySeconds(s) : 60)) : 10;
          result = await publishTikTok({ token: account.token, video, title: caption, seconds, onStep: node.step, signal: abortSignal });
        } else {
          // Instagram downloads the file itself, so it gets the (public, pre-signed) render URL.
          const a = accounts.instagram;
          if (!a) throw new RelayError("not_configured", "No Instagram account is linked.", { retryable: false });
          result = await publishInstagramReel({ userId: a.userId, token: a.token, videoUrl, caption, onStep: node.step, signal: abortSignal });
        }

        const where = platform === "facebook" ? accounts.facebook?.name : platform === "tiktok" ? accounts.tiktok?.name : `@${accounts.instagram?.username}`;
        const status = platform === "tiktok" && result.status === "draft" ? "Posted privately (only you can see it)" : result.status === "draft" ? "Saved as a private draft" : result.status === "published" ? "Published" : "Uploaded, still processing";
        node.done(`${status} · ${where}`);
        return { summary: `${status} on ${LABEL[platform]} (${where}).`, platform, status: result.status, id: result.id, url: result.url, where };
      });
    },
  });

/** A fresh URL for the video: the finished render, or the sample reel when there's none. */
async function videoUrlFor(jobId: string | undefined, origin: string, signal?: AbortSignal) {
  if (!jobId) return `${origin}${SAMPLE_REEL_URL}`;
  if (isStoryId(jobId)) return waitForReel(jobId, { maxMs: 90_000, signal });
  const job = await getRender(jobId, signal);
  if (job.url) return job.url;
  throw new RelayError("bad_request", job.status === "error" ? "That video failed to render, so there's nothing to post." : "The video is still rendering. Post it once it's ready.", { retryable: job.status !== "error" });
}

/**
 * Who decides before anything is posted. Refusals happen here, before the user is asked: the
 * platform must be allowed on this server (PUBLISH_ALLOW) and linked. Everything else waits for
 * the user. Reasons are shown to the user as written; how the agent should react to each is in
 * its instructions.
 */
export function publishApproval(ctx: ToolContext, allowed: ReadonlySet<string> = env.publishAllow) {
  return (input: PublishInput) => {
    const name = LABEL[input.platform];
    if (!allowed.has(input.platform)) return { type: "denied" as const, reason: `Posting to ${name} is turned off on this server.` };
    if (!ctx.accounts[input.platform]) return { type: "denied" as const, reason: `No ${name} account is linked.` };
    if (input.platform === "instagram" && input.visibility === "private") return { type: "denied" as const, reason: "Instagram can't post privately through its API." };
    if (input.platform === "tiktok" && input.visibility === "public") return { type: "denied" as const, reason: "TikTok posts stay private until TikTok audits this app." };
    return "user-approval" as const;
  };
}
