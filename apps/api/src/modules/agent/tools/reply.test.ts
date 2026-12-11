import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReplyOutput, SendReplyOutput } from "@relay/shared/replies";
import type { ToolContext } from "./context";

const instagramComments = vi.fn();
const facebookComments = vi.fn();
const replyToComment = vi.fn();
const generateText = vi.fn();

vi.mock("@/integrations/social/meta", () => ({
  instagramComments: (...a: unknown[]) => instagramComments(...a),
  facebookComments: (...a: unknown[]) => facebookComments(...a),
  replyToComment: (...a: unknown[]) => replyToComment(...a),
}));
vi.mock("@/ai/models", () => ({ CALL: {}, modelFor: () => "test-model" }));
vi.mock("ai", async (orig) => ({ ...(await orig<typeof import("ai")>()), generateText: (...a: unknown[]) => generateText(...a) }));

const { reply, sendReply, sendReplyApproval } = await import("./reply");
const { AppError } = await import("@/http/errors");

const project: ToolContext["project"] = { id: "p", name: "Tempo", url: "tempo.so", tagline: "Focus", connected: ["instagram"] };
const ig = { userId: "17", username: "tempo", token: "t" };
const fb = { pageId: "9", name: "Tempo Page", token: "t" };
const recent = new Date(Date.now() - 86_400_000).toISOString();

function ctx(accounts: ToolContext["accounts"]): ToolContext {
  return { writer: { write: () => {} } as unknown as ToolContext["writer"], project, accounts, origin: "http://localhost", timezone: "UTC", freshTikTok: async () => { throw new Error("unused"); }, memory: {} as ToolContext["memory"] };
}
const opts = { toolCallId: "c1", messages: [], abortSignal: new AbortController().signal, context: {} } as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("reply", () => {
  it("drafts answers for the comments worth it and reports platforms that failed", async () => {
    instagramComments.mockResolvedValue([{ id: "a", postId: "m", post: "Launch", author: "sam", mine: false, text: "Does it sync with Google Calendar?", at: recent, likes: 2, answered: false }]);
    facebookComments.mockRejectedValue(new AppError("not_configured", "Meta refused read the Page's comments: the app is missing a permission."));
    generateText.mockResolvedValue({ output: { replies: [{ id: "a", skip: false, why: "Product question", reply: "Yes, both ways since 2.4." }] } });

    const r = (await reply(ctx({ instagram: ig, facebook: fb })).execute!({}, opts)) as ReplyOutput;
    expect(instagramComments).toHaveBeenCalledWith("17", "tempo", "t", expect.anything());
    expect(r.drafts).toEqual([expect.objectContaining({ id: "a", platform: "instagram", reply: "Yes, both ways since 2.4." })]);
    expect(r.sources).toEqual([{ platform: "instagram", comments: 1 }, { platform: "facebook", comments: 0, error: expect.stringMatching(/missing a permission/) }]);
    expect(r.summary).toContain('a (instagram, @sam)');
  });

  it("refuses with nothing linked, and fails when every platform failed", async () => {
    await expect(reply(ctx({})).execute!({}, opts) as Promise<unknown>).rejects.toThrow(/No Instagram or Facebook account/);
    instagramComments.mockRejectedValue(new AppError("not_configured", "missing a permission"));
    await expect(reply(ctx({ instagram: ig })).execute!({}, opts) as Promise<unknown>).rejects.toThrow(/missing a permission/);
    expect(generateText).not.toHaveBeenCalled();
  });

  it("says so when there's nothing new to answer, without a model call", async () => {
    instagramComments.mockResolvedValue([{ id: "a", postId: "m", post: "x", author: "sam", mine: false, text: "Nice one, thank you", at: recent, likes: 0, answered: true }]);
    const r = (await reply(ctx({ instagram: ig })).execute!({}, opts)) as ReplyOutput;
    expect(r.drafts).toEqual([]);
    expect(r.note).toMatch(/Every comment is answered/);
    expect(generateText).not.toHaveBeenCalled();
  });
});

describe("send_reply", () => {
  it("sends each reply and reports the ones that failed", async () => {
    replyToComment.mockResolvedValueOnce({ id: "r1" }).mockRejectedValueOnce(new AppError("upstream", "Comment was deleted"));
    const r = (await sendReply(ctx({ instagram: ig })).execute!({ platform: "instagram", replies: [{ commentId: "a", text: "Yes" }, { commentId: "b", text: "No" }] }, opts)) as SendReplyOutput;
    expect(replyToComment).toHaveBeenCalledWith(expect.objectContaining({ platform: "instagram", commentId: "a", message: "Yes", token: "t" }));
    expect(r).toMatchObject({ sent: 1, where: "@tempo", results: [{ commentId: "a", ok: true, id: "r1" }, { commentId: "b", ok: false, error: "Comment was deleted" }] });
  });

  it("asks the user only when the platform is allowed and linked", () => {
    const input = { platform: "facebook" as const, replies: [{ commentId: "a", text: "hi" }] };
    expect(sendReplyApproval(ctx({ facebook: fb }), new Set(["facebook"]))(input)).toBe("user-approval");
    expect(sendReplyApproval(ctx({ facebook: fb }), new Set())(input)).toEqual({ type: "denied", reason: "Replying on Facebook is turned off on this server." });
    expect(sendReplyApproval(ctx({}), new Set(["facebook"]))(input)).toEqual({ type: "denied", reason: "No Facebook account is linked." });
  });
});
