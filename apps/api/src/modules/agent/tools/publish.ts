import { tool } from "ai";
import { z } from "zod";
import { isMediaSetId } from "@relay/shared/schemas";
import { canvasNode, runOnNode } from "../canvas";
import type { ToolContext } from "./context";
import { env } from "@/config/env";
import { AppError } from "@/http/errors";
import type { PublishResult } from "@/integrations/social/meta";
import { MaybePosted, PLATFORM_NAME, isDraft, sendPost } from "@/modules/posts/send";
import { MIN_LEAD_MS, postService } from "@/modules/posts/service";
import { formatAt } from "@/utils/time";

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
  at: z
    .string()
    .datetime({ offset: true })
    .optional()
    .describe("Post later, at this time: ISO 8601 with the user's UTC offset, e.g. 2026-12-14T18:00:00+01:00, at least 10 minutes from now. Leave out to post as soon as it's approved."),
  planItemId: z.string().optional().describe("The calendar entry this post fills, if it came from the calendar (its id)."),
});
export type PublishInput = z.infer<typeof publishInput>;

const LABEL = PLATFORM_NAME;

/** Saved privately rather than published: Facebook unless the user asked for public, and TikTok always. */
export const publishDraft = isDraft;

export const publish = ({ writer, accounts, origin, freshTikTok, project, threadId, timezone }: ToolContext) =>
  tool({
    description:
      "Post what make_media made (pass its jobId): a video as a Reel on a linked Facebook Page or Instagram account, or privately to TikTok; a carousel or image as a photo post on Instagram or Facebook. One call per platform. " +
      "With `at`, it's scheduled instead and goes out then, even with every browser closed. The user is always asked to approve first, and the approval covers the caption and the time.",
    inputSchema: publishInput,
    execute: async ({ platform, jobId, caption, visibility, at, planItemId }, { toolCallId, abortSignal }) => {
      const draft = publishDraft({ platform, visibility });
      const where = platform === "facebook" ? accounts.facebook?.name : platform === "tiktok" ? accounts.tiktok?.name : `@${accounts.instagram?.username}`;

      if (at) {
        const when = new Date(at);
        const node = canvasNode(writer, { action: "publish", title: `Schedule on ${LABEL[platform]}`, call: toolCallId });
        node.start("Scheduling");
        return runOnNode(node, async () => {
          const p = await postService.schedule({ projectId: project.id, threadId, platform, caption, mediaId: jobId, visibility, planItemId, at: when, timezone });
          const label = formatAt(when, timezone);
          node.done(`Scheduled · ${label}`);
          return {
            summary: `Scheduled on ${LABEL[platform]} (${where}) for ${label}. It goes out then, even with every browser closed. It's on the calendar, where it can be cancelled or posted now.`,
            platform,
            status: "scheduled" as const,
            id: p.id,
            at: when.toISOString(),
            where,
          };
        });
      }

      const node = canvasNode(writer, { action: "publish", title: `${draft ? "Save draft on" : "Post to"} ${LABEL[platform]}`, call: toolCallId });
      node.start(jobId && isMediaSetId(jobId) ? "Getting the images" : "Getting the video");
      return runOnNode(node, async () => {
        const result: PublishResult = await sendPost({ platform, mediaId: jobId, caption, visibility }, { accounts, origin, freshTikTok, onStep: node.step, signal: abortSignal }).catch((e) => {
          // A failure after the final request may have posted: say so rather than invite a retry.
          if (e instanceof MaybePosted) throw new AppError("upstream", `${LABEL[platform]} stopped answering after the post was sent (${e.message}). Check the account before trying again, so it isn't posted twice.`, { retryable: false });
          throw e;
        });
        const status = platform === "tiktok" && result.status === "draft" ? "Posted privately (only you can see it)" : result.status === "draft" ? "Saved as a private draft" : result.status === "published" ? "Published" : "Uploaded, still processing";
        node.done(`${status} · ${where}`);
        return { summary: `${status} on ${LABEL[platform]} (${where}).`, platform, status: result.status, id: result.id, url: result.url, where };
      });
    },
  });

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
    if (input.at && new Date(input.at).getTime() < Date.now() + MIN_LEAD_MS - 60_000) return { type: "denied" as const, reason: "A scheduled post needs a time at least 10 minutes from now." };
    return "user-approval" as const;
  };
}
