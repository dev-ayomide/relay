import { tool } from "ai";
import { z } from "zod";
import { REPLY_MAX, type ReplyOutput, type ReplyPlatform, type ReplySource, type SendReplyOutput, type SendReplyResult } from "@relay/shared/replies";
import { env } from "@/config/env";
import { AppError, errorDetails } from "@/http/errors";
import { facebookComments, instagramComments, replyToComment, type SocialComment } from "@/integrations/social/meta";
import { draftReplies, pickComments } from "@/modules/replies/service";
import { canvasNode, runOnNode } from "../canvas";
import { ask } from "./content";
import type { ToolContext } from "./context";

const LABEL = { facebook: "Facebook", instagram: "Instagram" } as const;
const REPLY_PLATFORM = z.enum(["instagram", "facebook"]);

/**
 * reply: reads the comments on the linked accounts' recent posts, picks the ones worth answering
 * (in code), and drafts an answer to each. Sends nothing: send_reply does that, after approval.
 */
export const reply = ({ writer, project, accounts }: ToolContext) =>
  tool({
    description:
      "Find comments on the linked Instagram and Facebook accounts' recent posts that are worth answering, and draft a reply to each in the brand's voice. " +
      "Sends nothing; the card shows the drafts. TikTok comments can't be read.",
    inputSchema: z.object({
      platforms: z.array(REPLY_PLATFORM).optional().describe("Defaults to every linked Instagram and Facebook account"),
      post: z.string().max(300).optional().describe("Only this post: its link or id, when the user names one"),
    }),
    execute: async ({ platforms, post }, { toolCallId, abortSignal }): Promise<ReplyOutput> => {
      const node = canvasNode(writer, { action: "answer", title: "Comments worth answering", call: toolCallId });
      node.start("Reading comments");
      return runOnNode(node, async () => {
        const wanted = (platforms?.length ? platforms : (["instagram", "facebook"] as const)).filter((p) => accounts[p]);
        if (!wanted.length) throw new AppError("not_configured", "No Instagram or Facebook account is linked, so there are no comments to read.");

        const sources: ReplySource[] = [];
        const all: (SocialComment & { platform: ReplyPlatform })[] = [];
        for (const p of wanted) {
          try {
            const found = p === "instagram" ? await instagramComments(accounts.instagram!.userId, accounts.instagram!.username, accounts.instagram!.token, { signal: abortSignal }) : await facebookComments(accounts.facebook!.pageId, accounts.facebook!.token, { signal: abortSignal });
            const mine = post ? found.filter((c) => c.postId === post || (c.postUrl && post.includes(c.postUrl.replace(/\/$/, "")))) : found;
            sources.push({ platform: p, comments: mine.length });
            all.push(...mine.map((c) => ({ ...c, platform: p })));
          } catch (e) {
            if (abortSignal?.aborted) throw e;
            sources.push({ platform: p, comments: 0, error: String(errorDetails(e).message) });
          }
        }
        if (accounts.tiktok && !platforms?.length) sources.push({ platform: "tiktok", comments: 0, error: "TikTok has no public API for reading or answering comments." });
        if (sources.every((s) => s.error)) throw new AppError("upstream", sources.map((s) => `${s.platform}: ${s.error}`).join(" "));

        const { picked, skipped } = pickComments(all);
        node.step(picked.length ? `Drafting ${picked.length} ${picked.length === 1 ? "reply" : "replies"}` : "Nothing new to answer", 0.5);
        const drafted = await draftReplies(ask(abortSignal), project, picked);
        const left = { ...skipped };
        for (const [k, v] of Object.entries(drafted.skipped)) left[k] = (left[k] ?? 0) + v;

        const n = drafted.drafts.length;
        const read = all.length;
        const note = read && !n ? "Every comment is answered, old, or not worth a reply." : !read ? "No comments on the recent posts yet." : undefined;
        node.done(n ? `${n} to answer · ${read} read` : (note ?? "Nothing to answer"));
        const lines = drafted.drafts.map((d) => `- ${d.id} (${d.platform}, @${d.author}): "${d.text.slice(0, 120)}" → "${d.reply}"${d.flags ? ` [fails: ${d.flags.join("; ")}]` : ""}`);
        return {
          summary: [`${n} of ${read} comments worth answering.`, ...lines, ...sources.filter((s) => s.error).map((s) => `${s.platform}: ${s.error}`)].join("\n"),
          drafts: drafted.drafts,
          skipped: left,
          sources,
          ...(note ? { note } : {}),
        };
      });
    },
  });

export const sendReplyInput = z.object({
  platform: REPLY_PLATFORM,
  replies: z
    .array(z.object({ commentId: z.string().min(1).max(100).describe("The comment's id from reply"), text: z.string().min(1).max(REPLY_MAX).describe("The answer as the user approved it") }))
    .min(1)
    .max(10),
});
export type SendReplyInput = z.infer<typeof sendReplyInput>;

/** send_reply: posts answers to comments, publicly, as the account. Always behind the user's approval. */
export const sendReply = ({ writer, accounts }: ToolContext) =>
  tool({
    description: "Post replies to comments (ids from reply), publicly, as the linked account. One call per platform. The user always approves first.",
    inputSchema: sendReplyInput,
    execute: async ({ platform, replies }, { toolCallId, abortSignal }): Promise<SendReplyOutput> => {
      const node = canvasNode(writer, { action: "publish", title: `Reply on ${LABEL[platform]}`, call: toolCallId });
      node.start("Sending replies");
      return runOnNode(node, async () => {
        const token = platform === "instagram" ? accounts.instagram?.token : accounts.facebook?.token;
        if (!token) throw new AppError("not_configured", `No ${LABEL[platform]} account is linked.`);
        const results: SendReplyResult[] = [];
        // One at a time: a refusal partway through shouldn't leave the user guessing which went out.
        for (const [i, r] of replies.entries()) {
          node.step(`Replying ${i + 1} of ${replies.length}`, (i + 1) / (replies.length + 1));
          try {
            const { id } = await replyToComment({ platform, commentId: r.commentId, message: r.text, token, signal: abortSignal });
            results.push({ commentId: r.commentId, ok: true, id });
          } catch (e) {
            if (abortSignal?.aborted) throw e;
            results.push({ commentId: r.commentId, ok: false, error: String(errorDetails(e).message) });
          }
        }
        const sent = results.filter((r) => r.ok).length;
        if (!sent) throw new AppError("upstream", results[0]?.error ?? "No reply could be sent.");
        const where = platform === "instagram" ? `@${accounts.instagram?.username}` : accounts.facebook?.name;
        node.done(`${sent} of ${replies.length} sent · ${where}`);
        const failed = results.filter((r) => !r.ok);
        return {
          summary: `Sent ${sent} of ${replies.length} replies on ${LABEL[platform]} (${where}).${failed.length ? ` Failed: ${failed.map((f) => `${f.commentId} (${f.error})`).join("; ")}` : ""}`,
          platform,
          where,
          sent,
          results,
        };
      });
    },
  });

/** Same rule as publish: refused here when the platform is off on this server or not linked, else the user decides. */
export function sendReplyApproval(ctx: ToolContext, allowed: ReadonlySet<string> = env.publishAllow) {
  return (input: SendReplyInput) => {
    const name = LABEL[input.platform];
    if (!allowed.has(input.platform)) return { type: "denied" as const, reason: `Replying on ${name} is turned off on this server.` };
    if (!ctx.accounts[input.platform]) return { type: "denied" as const, reason: `No ${name} account is linked.` };
    return "user-approval" as const;
  };
}
