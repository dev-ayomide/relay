/** Platforms Relay can answer comments on. TikTok has no public API for it. */
export type ReplyPlatform = "instagram" | "facebook";

/** A comment worth answering, with the answer Relay drafted. Nothing is sent until the user approves. */
export type ReplyDraft = {
  /** The comment's id: what send_reply takes. */
  id: string;
  platform: ReplyPlatform;
  postId: string;
  postUrl?: string;
  /** The start of the post's caption, so the user knows where it was said. */
  post: string;
  author: string;
  text: string;
  at?: string;
  /** Why this one is worth answering. */
  why: string;
  reply: string;
  /** Checks the reply still fails after a fix round. */
  flags?: string[];
};

/** What each platform managed: comments read, or why it couldn't. */
export type ReplySource = { platform: ReplyPlatform | "tiktok"; comments: number; error?: string };

export type ReplyOutput = {
  summary: string;
  drafts: ReplyDraft[];
  /** Comments left alone, by reason ("already answered": 4). */
  skipped: Record<string, number>;
  sources: ReplySource[];
  note?: string;
};

export type SendReplyResult = { commentId: string; ok: boolean; id?: string; error?: string };
export type SendReplyOutput = { summary: string; platform: ReplyPlatform; where?: string; sent: number; results: SendReplyResult[] };

/** Replies stay short: a comment thread isn't a caption. */
export const REPLY_MAX = 300;
