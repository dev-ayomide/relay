import { SAMPLE_REEL_URL } from "@relay/shared/sample";
import { isMediaSetId } from "@relay/shared/schemas";
import { isStoryId } from "@relay/shared/story";
import { getMediaSet } from "@/carousel/make-carousel";
import { AppError } from "@/http/errors";
import { getRender } from "@/integrations/media/deapi";
import { fetchOrThrow } from "@/integrations/request";
import { findFacebookPost, findInstagramPost, publishFacebookPhotos, publishFacebookReel, publishInstagramPhotos, publishInstagramReel, type PublishResult } from "@/integrations/social/meta";
import { publishTikTok, type TikTokAccount } from "@/integrations/social/tiktok";
import type { LinkedAccounts } from "@/modules/connect/repository";
import { getStory, storySeconds, waitForReel } from "@/video/make-story";

export type Platform = "facebook" | "instagram" | "tiktok";
export const PLATFORM_NAME = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok" } as const;

export type SendInput = { platform: Platform; mediaId?: string | null; caption: string; visibility?: "private" | "public" | null };

/** Saved privately rather than published: Facebook unless the user asked for public, and TikTok always. */
export const isDraft = ({ platform, visibility }: Pick<SendInput, "platform" | "visibility">) => (platform === "facebook" && visibility !== "public") || platform === "tiktok";

export type SendDeps = {
  accounts: LinkedAccounts;
  freshTikTok: (signal?: AbortSignal) => Promise<TikTokAccount>;
  /** The web app's origin, for the sample reel. */
  origin: string;
  onStep: (detail: string, progress?: number) => void;
  signal?: AbortSignal;
};

/**
 * The request after which the post may exist. Up to it, a failure left nothing on the platform and
 * trying again is safe. After it, nothing is retried blindly: see `whetherPosted`.
 */
const COMMITS: Record<Platform, RegExp> = { facebook: /^(Publishing|Saving as)/, instagram: /^Publishing/, tiktok: /^Uploading/ };

/** Thrown when posting failed after the point where the post may already exist. */
export class MaybePosted extends Error {
  constructor(readonly cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
  }
}

/**
 * Posts one thing on one platform, the same way for "post now" and for a scheduled post. A failure
 * after the final request is rethrown as `MaybePosted`, so the caller checks before trying again.
 */
export async function sendPost(input: SendInput, d: SendDeps): Promise<PublishResult> {
  let committed = false;
  const onStep = (detail: string, progress?: number) => {
    if (COMMITS[input.platform].test(detail)) committed = true;
    d.onStep(detail, progress);
  };
  try {
    return await send(input, { ...d, onStep });
  } catch (e) {
    if (committed && !d.signal?.aborted) throw new MaybePosted(e);
    throw e;
  }
}

async function send({ platform, mediaId, caption, visibility }: SendInput, { accounts, freshTikTok, origin, onStep, signal }: SendDeps): Promise<PublishResult> {
  const draft = isDraft({ platform, visibility });
  if (mediaId && isMediaSetId(mediaId)) {
    const set = await getMediaSet(mediaId);
    if (!set) throw new AppError("bad_request", "That carousel doesn't exist (or has expired).", { retryable: false });
    const images = set.slides.map((x) => x.url);
    if (platform === "instagram") {
      const a = accounts.instagram;
      if (!a) throw new AppError("not_configured", "No Instagram account is linked.");
      return publishInstagramPhotos({ userId: a.userId, token: a.token, images, caption, onStep, signal });
    }
    if (platform === "facebook") {
      const a = accounts.facebook;
      if (!a) throw new AppError("not_configured", "No Facebook Page is linked.");
      return publishFacebookPhotos({ pageId: a.pageId, token: a.token, images, message: caption, draft, onStep, signal });
    }
    throw new AppError("bad_request", "Relay can't post photos to TikTok yet.", { retryable: false });
  }
  const videoUrl = await videoUrlFor(mediaId ?? undefined, origin, signal);
  if (platform === "facebook") {
    const a = accounts.facebook;
    if (!a) throw new AppError("not_configured", "No Facebook Page is linked.");
    const video = await fetchOrThrow("the video host", videoUrl, { timeoutMs: 60_000, signal }).then((r) => r.arrayBuffer());
    return publishFacebookReel({ pageId: a.pageId, token: a.token, video, description: caption, draft, onStep, signal });
  }
  if (platform === "tiktok") {
    if (!accounts.tiktok) throw new AppError("not_configured", "No TikTok account is linked.");
    const account = await freshTikTok(signal);
    const video = await fetchOrThrow("the video host", videoUrl, { timeoutMs: 60_000, signal }).then((r) => r.arrayBuffer());
    const seconds = mediaId && isStoryId(mediaId) ? await getStory(mediaId).then((s) => (s ? storySeconds(s) : 60)) : 10;
    return publishTikTok({ token: account.token, video, title: caption, seconds, onStep, signal });
  }
  // Instagram downloads the file itself, so it gets the (public, pre-signed) render URL.
  const a = accounts.instagram;
  if (!a) throw new AppError("not_configured", "No Instagram account is linked.");
  return publishInstagramReel({ userId: a.userId, token: a.token, videoUrl, caption, onStep, signal });
}

/** A fresh URL for the video: the finished render, or the sample reel when there's none. */
async function videoUrlFor(mediaId: string | undefined, origin: string, signal?: AbortSignal) {
  if (!mediaId) return `${origin}${SAMPLE_REEL_URL}`;
  if (isStoryId(mediaId)) return waitForReel(mediaId, { maxMs: 90_000, signal });
  const job = await getRender(mediaId, signal);
  if (job.url) return job.url;
  throw new AppError("bad_request", job.status === "error" ? "That video failed to render, so there's nothing to post." : "The video is still rendering. Post it once it's ready.", { retryable: job.status !== "error" });
}

/**
 * After a failure past the final request: did the post go out? Looks for the caption among the
 * account's newest posts since `since`. `undefined` when the platform can't tell us (TikTok, and
 * Facebook drafts, which aren't listed).
 */
export async function whetherPosted(input: SendInput, accounts: LinkedAccounts, since: Date, signal?: AbortSignal): Promise<{ id: string; url?: string } | null | undefined> {
  if (input.platform === "instagram" && accounts.instagram) return findInstagramPost({ userId: accounts.instagram.userId, token: accounts.instagram.token, caption: input.caption, since, signal });
  if (input.platform === "facebook" && accounts.facebook && !isDraft(input)) return findFacebookPost({ pageId: accounts.facebook.pageId, token: accounts.facebook.token, caption: input.caption, since, signal });
  return undefined;
}
