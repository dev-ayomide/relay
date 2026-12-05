import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { canvasNode, runOnNode } from "../canvas";
import { SAMPLE_REEL_URL } from "../sample";
import type { ToolContext } from "./context";
import { env } from "@/lib/env";
import { fetchOrThrow, RelayError } from "@/lib/errors";
import { publishFacebookReel, publishInstagramReel, type PublishResult } from "@/lib/social/meta";

/**
 * publish: post the chat's video as a Reel on a linked Facebook Page or Instagram account.
 * Always behind the user's approval (see `publishApproval`), signed so it can't be forged.
 * Until Phase 4 renders real videos, what gets posted is the sample reel.
 */

export const publishInput = z.object({
  platform: z.enum(["facebook", "instagram"]),
  caption: z.string().min(1).max(2200).describe("The post caption, in the brand's voice"),
  visibility: z
    .enum(["private", "public"])
    .default("private")
    .describe("Facebook: 'private' saves an unpublished draft only Page admins see. Use 'public' only when the user explicitly asks to publish publicly. Instagram posts are always public."),
});
export type PublishInput = z.infer<typeof publishInput>;

const LABEL = { facebook: "Facebook", instagram: "Instagram" } as const;

export const publish = ({ writer, accounts, origin }: ToolContext) =>
  tool({
    description:
      "Post the latest video in this chat as a Reel on a linked Facebook Page or Instagram account. One call per platform. " +
      "The user is always asked to approve first. In this build the video is a sample reel; real rendering comes later.",
    inputSchema: publishInput,
    execute: async ({ platform, caption, visibility }, { toolCallId, abortSignal }) => {
      const draft = platform === "facebook" && visibility === "private";
      const node = canvasNode(writer, { action: "publish", title: `${draft ? "Save draft on" : "Post to"} ${LABEL[platform]}`, call: toolCallId });
      node.start("Getting the video");

      return runOnNode(node, async () => {
        const video = await fetchOrThrow("Relay's media", `${origin}${SAMPLE_REEL_URL}`, { timeoutMs: 30_000, signal: abortSignal }).then((r) => r.arrayBuffer());
        let result: PublishResult;
        if (platform === "facebook") {
          const a = accounts.facebook;
          if (!a) throw new RelayError("not_configured", "No Facebook Page is linked.", { retryable: false });
          result = await publishFacebookReel({ pageId: a.pageId, token: a.token, video, description: caption, draft, onStep: node.step, signal: abortSignal });
        } else {
          const a = accounts.instagram;
          if (!a) throw new RelayError("not_configured", "No Instagram account is linked.", { retryable: false });
          result = await publishInstagramReel({ userId: a.userId, token: a.token, videoUrl: `${origin}${SAMPLE_REEL_URL}`, caption, onStep: node.step, signal: abortSignal });
        }

        const where = platform === "facebook" ? accounts.facebook?.name : `@${accounts.instagram?.username}`;
        const status = result.status === "draft" ? "Saved as a private draft" : result.status === "published" ? "Published" : "Uploaded, still processing";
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
    if (input.platform === "instagram" && input.visibility === "private") return { type: "denied" as const, reason: "Instagram can't post privately through its API." };
    return "user-approval" as const;
  };
}
