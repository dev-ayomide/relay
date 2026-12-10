import { tool } from "ai";
import { z } from "zod";
import { canvasNode, runOnNode } from "../canvas";
import { SAMPLE_REEL_URL } from "@relay/shared/sample";
import type { ToolContext } from "./context";
import { env } from "@/config/env";
import { AppError } from "@/http/errors";
import { fetchOrThrow } from "@/integrations/request";
import { publishFacebookPhotos, publishFacebookReel, publishInstagramPhotos, publishInstagramReel, type PublishResult } from "@/integrations/social/meta";
import { getMediaSet } from "@/carousel/make-carousel";
import { isMediaSetId } from "@relay/shared/schemas";
import { getRender } from "@/integrations/media/deapi";
import { getStory, storySeconds, waitForReel } from "@/video/make-story";
import { publishTikTok } from "@/integrations/social/tiktok";
import { isStoryId } from "@relay/shared/story";

/**
 * publish: post what Relay made on a linked Facebook Page, Instagram account or TikTok: a video as
 * a Reel (TikTok: always private while the app is unaudited), or a carousel or image as a photo post
 * (Instagram and Facebook; TikTok's photo posts need a verified domain).
 * Always behind the user's approval (see `publishApproval`), signed so it can't be forged.
 * The video is identified by its render's jobId; its URL is fetched fresh at posting time.
 * With no video in the chat, the sample reel is posted instead.
 */

export const publishInput = z.object({
  platform: z.enum(["facebook", "instagram", "tiktok"]),
  jobId: z.string().optional().describe("What to post: the jobId make_media returned (a video, carousel or image). Omit only when nothing was made."),
  caption: z.string().min(1).max(2200).describe("The post caption, in the brand's voice"),
  visibility: z
    .enum(["private", "public"])
    .optional()
    .describe(
      "Facebook: left out or 'private' saves an unpublished draft only Page admins see; 'public' only when the user explicitly asks to publish publicly. " +
        "Instagram posts are always public and TikTok posts always private, so leave it out for them.",
    ),
});
export type PublishInput = z.infer<typeof publishInput>;

const LABEL = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok" } as const;

/** Saved privately rather than published: Facebook unless the user asked for public, and TikTok always. */
export const publishDraft = ({ platform, visibility }: Pick<PublishInput, "platform" | "visibility">) => (platform === "facebook" && visibility !== "public") || platform === "tiktok";

export const publish = ({ writer, accounts, origin, freshTikTok }: ToolContext) =>
  tool({
    description:
      "Post what make_media made (pass its jobId): a video as a Reel on a linked Facebook Page or Instagram account, or privately to TikTok; a carousel or image as a photo post on Instagram or Facebook. One call per platform. " +
      "The user is always asked to approve first.",
    inputSchema: publishInput,
    execute: async ({ platform, jobId, caption, visibility }, { toolCallId, abortSignal }) => {
      const draft = publishDraft({ platform, visibility });
      const node = canvasNode(writer, { action: "publish", title: `${draft ? "Save draft on" : "Post to"} ${LABEL[platform]}`, call: toolCallId });
      const photos = !!jobId && isMediaSetId(jobId);
      node.start(photos ? "Getting the images" : "Getting the video");

      return runOnNode(node, async () => {
        let result: PublishResult;
        if (photos) {
          const set = await getMediaSet(jobId!);
          if (!set) throw new AppError("bad_request", "That carousel doesn't exist (or has expired).", { retryable: false });
          const images = set.slides.map((x) => x.url);
          if (platform === "instagram") {
            const a = accounts.instagram;
            if (!a) throw new AppError("not_configured", "No Instagram account is linked.");
            result = await publishInstagramPhotos({ userId: a.userId, token: a.token, images, caption, onStep: node.step, signal: abortSignal });
          } else if (platform === "facebook") {
            const a = accounts.facebook;
            if (!a) throw new AppError("not_configured", "No Facebook Page is linked.");
            result = await publishFacebookPhotos({ pageId: a.pageId, token: a.token, images, message: caption, draft, onStep: node.step, signal: abortSignal });
          } else throw new AppError("bad_request", "Relay can't post photos to TikTok yet.", { retryable: false });
          return finish(result);
        }
        const videoUrl = await videoUrlFor(jobId, origin, abortSignal);
        if (platform === "facebook") {
          const a = accounts.facebook;
          if (!a) throw new AppError("not_configured", "No Facebook Page is linked.");
          const video = await fetchOrThrow("the video host", videoUrl, { timeoutMs: 60_000, signal: abortSignal }).then((r) => r.arrayBuffer());
          result = await publishFacebookReel({ pageId: a.pageId, token: a.token, video, description: caption, draft, onStep: node.step, signal: abortSignal });
        } else if (platform === "tiktok") {
          if (!accounts.tiktok) throw new AppError("not_configured", "No TikTok account is linked.");
          const account = await freshTikTok(abortSignal);
          const video = await fetchOrThrow("the video host", videoUrl, { timeoutMs: 60_000, signal: abortSignal }).then((r) => r.arrayBuffer());
          const seconds = jobId && isStoryId(jobId) ? await getStory(jobId).then((s) => (s ? storySeconds(s) : 60)) : 10;
          result = await publishTikTok({ token: account.token, video, title: caption, seconds, onStep: node.step, signal: abortSignal });
        } else {
          // Instagram downloads the file itself, so it gets the (public, pre-signed) render URL.
          const a = accounts.instagram;
          if (!a) throw new AppError("not_configured", "No Instagram account is linked.");
          result = await publishInstagramReel({ userId: a.userId, token: a.token, videoUrl, caption, onStep: node.step, signal: abortSignal });
        }

        return finish(result);
      });

      function finish(result: PublishResult) {
        const where = platform === "facebook" ? accounts.facebook?.name : platform === "tiktok" ? accounts.tiktok?.name : `@${accounts.instagram?.username}`;
        const status = platform === "tiktok" && result.status === "draft" ? "Posted privately (only you can see it)" : result.status === "draft" ? "Saved as a private draft" : result.status === "published" ? "Published" : "Uploaded, still processing";
        node.done(`${status} · ${where}`);
        return { summary: `${status} on ${LABEL[platform]} (${where}).`, platform, status: result.status, id: result.id, url: result.url, where };
      }
    },
  });

/** A fresh URL for the video: the finished render, or the sample reel when there's none. */
async function videoUrlFor(jobId: string | undefined, origin: string, signal?: AbortSignal) {
  if (!jobId) return `${origin}${SAMPLE_REEL_URL}`;
  if (isStoryId(jobId)) return waitForReel(jobId, { maxMs: 90_000, signal });
  const job = await getRender(jobId, signal);
  if (job.url) return job.url;
  throw new AppError("bad_request", job.status === "error" ? "That video failed to render, so there's nothing to post." : "The video is still rendering. Post it once it's ready.", { retryable: job.status !== "error" });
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
    // Only an explicit ask: left out, Instagram's only option (public) is what the card shows.
    if (input.platform === "instagram" && input.visibility === "private") return { type: "denied" as const, reason: "Instagram can't post privately through its API." };
    if (input.platform === "tiktok" && input.visibility === "public") return { type: "denied" as const, reason: "TikTok posts stay private until TikTok audits this app." };
    if (input.platform === "tiktok" && input.jobId && isMediaSetId(input.jobId)) return { type: "denied" as const, reason: "Relay can't post photos to TikTok yet: TikTok needs a verified domain for them." };
    return "user-approval" as const;
  };
}
