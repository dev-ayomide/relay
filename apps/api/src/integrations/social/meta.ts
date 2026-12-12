import { env } from "@/config/env";
import { logger } from "@/config/logger";
import { AppError } from "@/http/errors";
import { request } from "@/integrations/request";
import { pause } from "@/utils/async";

/**
 * Meta Graph API: Facebook Login for Business, Page Reels and Instagram Reels.
 * Docs: developers.facebook.com/docs/video-api/guides/reels-publishing,
 *       developers.facebook.com/docs/instagram-platform/content-publishing
 */

export const GRAPH_VERSION = "v24.0";
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

type GraphError = { message?: string; type?: string; code?: number; error_subcode?: number; error_user_msg?: string };

/** Turn a Graph API error into something a person can act on. */
function graphError(e: GraphError | undefined, what: string): AppError {
  const code = e?.code;
  const detail = e?.error_user_msg || e?.message || "unknown error";
  logger.warn(`Meta refused to ${what}`, { code, subcode: e?.error_subcode, type: e?.type, detail: e?.message });
  if (code === 190) return new AppError("not_configured", "Your Meta login has expired or was revoked. Reconnect the account.");
  if (code === 10 || (code !== undefined && code >= 200 && code < 300))
    return new AppError("not_configured", `Meta refused ${what}: the app is missing a permission (${detail}). Reconnect and grant it.`);
  if (code === 4 || code === 17 || code === 32 || code === 613) return new AppError("upstream", "Meta is rate-limiting this account. Try again in a few minutes.", { retryable: true });
  return new AppError("upstream", `Meta couldn't ${what}: ${detail}`, { retryable: code === 1 || code === 2 });
}

type GraphInit = { method?: "GET" | "POST"; params?: Record<string, string | undefined>; token?: string; signal?: AbortSignal; timeoutMs?: number };

/** One Graph call. Tokens go in the query (Meta's convention) and are never logged. */
async function graph<T>(path: string, what: string, { method = "GET", params = {}, token, signal, timeoutMs = 20_000 }: GraphInit = {}): Promise<T> {
  const qs = new URLSearchParams(Object.entries({ ...params, access_token: token }).filter((e): e is [string, string] => e[1] !== undefined));
  const url = method === "GET" ? `${GRAPH}/${path}?${qs}` : `${GRAPH}/${path}`;
  const res = await request("Meta", url, {
    method,
    headers: method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : undefined,
    body: method === "POST" ? qs : undefined,
    what,
    timeoutMs,
    signal,
  });
  const body = (await res.json().catch(() => null)) as (T & { error?: GraphError }) | null;
  if (!res.ok || !body || body.error) throw graphError(body?.error, what);
  return body;
}

/* ------------------------------------------------------------------ */
/* Login                                                               */
/* ------------------------------------------------------------------ */

export type SocialPlatform = "facebook" | "instagram";

export function metaLoginAvailable(p: SocialPlatform) {
  return !!(env.meta.appId && env.meta.appSecret && (p === "facebook" ? env.meta.fbConfigId : env.meta.igConfigId));
}

/** Facebook Login for Business: the configuration (config_id) carries the permissions requested. */
export function loginUrl(p: SocialPlatform, state: string, redirectUri: string) {
  const qs = new URLSearchParams({
    client_id: env.meta.appId!,
    redirect_uri: redirectUri,
    state,
    response_type: "code",
    config_id: (p === "facebook" ? env.meta.fbConfigId : env.meta.igConfigId)!,
    override_default_response_type: "true",
  });
  return `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth?${qs}`;
}

/** Code → user token → long-lived (60-day) user token. */
export async function exchangeCode(code: string, redirectUri: string, signal?: AbortSignal) {
  const short = await graph<{ access_token: string }>("oauth/access_token", "finish signing in", {
    params: { client_id: env.meta.appId, client_secret: env.meta.appSecret, redirect_uri: redirectUri, code },
    signal,
  });
  return longLived(short.access_token, signal);
}

export async function longLived(token: string, signal?: AbortSignal) {
  const r = await graph<{ access_token: string }>("oauth/access_token", "extend the login", {
    params: { grant_type: "fb_exchange_token", client_id: env.meta.appId, client_secret: env.meta.appSecret, fb_exchange_token: token },
    signal,
  });
  return r.access_token;
}

/**
 * When a token stops working, from Meta's debug endpoint (asked with the app's own token). Page
 * tokens never expire (null); the Instagram login is a user token that lasts 60 days.
 */
export async function metaTokenInfo(token: string, signal?: AbortSignal) {
  const r = await graph<{ data: { is_valid: boolean; expires_at?: number } }>("debug_token", "check the login", {
    params: { input_token: token },
    token: `${env.meta.appId}|${env.meta.appSecret}`,
    signal,
  });
  return { valid: r.data.is_valid, expiresAt: r.data.expires_at ? new Date(r.data.expires_at * 1000) : null };
}

type Page = { id: string; name: string; access_token?: string; tasks?: string[]; instagram_business_account?: { id: string; username?: string } };

/** The Page to post to: the first one the person can create content on. Its Page token doesn't expire. */
export async function facebookPageFor(userToken: string, signal?: AbortSignal) {
  const { data } = await graph<{ data: Page[] }>("me/accounts", "list your Pages", { params: { fields: "id,name,access_token,tasks" }, token: userToken, signal });
  const page = data.find((p) => p.access_token && (!p.tasks || p.tasks.includes("CREATE_CONTENT")));
  if (!page?.access_token) throw new AppError("not_configured", "No Facebook Page you can post to was shared with Relay. Reconnect and pick a Page.");
  return { pageId: page.id, name: page.name, token: page.access_token };
}

/** The Instagram professional account linked to one of the person's Pages. */
export async function instagramFor(userToken: string, signal?: AbortSignal) {
  const { data } = await graph<{ data: Page[] }>("me/accounts", "list your Pages", { params: { fields: "id,name,instagram_business_account{id,username}" }, token: userToken, signal });
  const ig = data.find((p) => p.instagram_business_account)?.instagram_business_account;
  if (!ig) throw new AppError("not_configured", "No Instagram professional account is linked to a Page you shared. Link one in Meta Business Suite, then reconnect.");
  return { userId: ig.id, username: ig.username ?? "instagram", token: userToken };
}

/** Confirm a stored token still works and get the display name. */
export async function checkFacebook(pageId: string | undefined, token: string, signal?: AbortSignal) {
  const me = await graph<{ id: string; name: string }>(pageId ?? "me", "check the Page", { params: { fields: "id,name" }, token, signal });
  return { pageId: me.id, name: me.name, token };
}

export async function checkInstagram(userId: string, token: string, signal?: AbortSignal) {
  const me = await graph<{ id: string; username: string }>(userId, "check the Instagram account", { params: { fields: "id,username" }, token, signal });
  return { userId: me.id, username: me.username, token };
}

/* ------------------------------------------------------------------ */
/* Publishing                                                          */
/* ------------------------------------------------------------------ */

type Step = (detail: string, progress?: number) => void;

export type PublishResult = { id: string; status: "published" | "draft" | "processing"; url?: string };

/**
 * A Reel on a Facebook Page: start → upload the bytes → finish (published, or an unpublished draft
 * only Page admins can see) → wait for processing. https://developers.facebook.com/docs/video-api/guides/reels-publishing
 */
export async function publishFacebookReel(o: { pageId: string; token: string; video: ArrayBuffer; description: string; draft: boolean; onStep: Step; signal?: AbortSignal }): Promise<PublishResult> {
  o.onStep("Starting the upload", 0.1);
  const start = await graph<{ video_id: string; upload_url?: string }>(`${o.pageId}/video_reels`, "start the upload", { method: "POST", params: { upload_phase: "start" }, token: o.token, signal: o.signal });

  o.onStep(`Uploading ${(o.video.byteLength / 1e6).toFixed(1)} MB`, 0.3);
  const uploadUrl = start.upload_url ?? `https://rupload.facebook.com/video-upload/${GRAPH_VERSION}/${start.video_id}`;
  const up = await request("Facebook", uploadUrl, {
    method: "POST",
    headers: { Authorization: `OAuth ${o.token}`, offset: "0", file_size: String(o.video.byteLength) },
    body: o.video,
    what: "upload the video",
    timeoutMs: 120_000,
    signal: o.signal,
  });
  const upBody = (await up.json().catch(() => null)) as { success?: boolean; error?: GraphError } | null;
  if (!up.ok || !upBody?.success) throw graphError(upBody?.error, "upload the video");

  o.onStep(o.draft ? "Saving as a private draft" : "Publishing", 0.6);
  await graph(`${o.pageId}/video_reels`, o.draft ? "save the draft" : "publish the Reel", {
    method: "POST",
    params: { upload_phase: "finish", video_id: start.video_id, video_state: o.draft ? "DRAFT" : "PUBLISHED", description: o.description },
    token: o.token,
    signal: o.signal,
  });

  // Processing usually takes 10-40 s for a short clip. Past ~90 s we report "processing" and stop waiting.
  for (let i = 0; i < 30; i++) {
    const s = await graph<{ status?: { video_status?: string; processing_phase?: { status?: string }; publishing_phase?: { status?: string } }; permalink_url?: string }>(
      start.video_id,
      "check the video",
      { params: { fields: "status,permalink_url" }, token: o.token, signal: o.signal },
    );
    const vs = s.status?.video_status;
    if (vs === "error") throw new AppError("upstream", "Facebook couldn't process the video.", { retryable: false });
    const processed = vs === "ready" || s.status?.processing_phase?.status === "complete";
    const published = s.status?.publishing_phase?.status === "complete";
    if (processed && (o.draft || published)) {
      const url = s.permalink_url ? (s.permalink_url.startsWith("http") ? s.permalink_url : `https://www.facebook.com${s.permalink_url}`) : undefined;
      return { id: start.video_id, status: o.draft ? "draft" : "published", url };
    }
    o.onStep(`Facebook is processing the video (${vs ?? "queued"})`, 0.6 + Math.min(0.35, i * 0.02));
    await pause(3000, o.signal);
  }
  return { id: start.video_id, status: "processing" };
}

/**
 * A Reel on Instagram: create a container from a public video URL → wait until FINISHED → publish.
 * Instagram fetches the file itself, so the URL must be publicly reachable (not localhost).
 */
export async function publishInstagramReel(o: { userId: string; token: string; videoUrl: string; caption: string; onStep: Step; signal?: AbortSignal }): Promise<PublishResult> {
  if (/^https?:\/\/(localhost|127\.)/.test(o.videoUrl)) throw new AppError("not_configured", "Instagram has to download the video from a public URL, so it can't post from localhost. Try it on the deployed site.");
  o.onStep("Sending the video to Instagram", 0.2);
  const c = await graph<{ id: string }>(`${o.userId}/media`, "create the post", { method: "POST", params: { media_type: "REELS", video_url: o.videoUrl, caption: o.caption }, token: o.token, signal: o.signal });
  for (let i = 0; i < 30; i++) {
    const s = await graph<{ status_code?: string }>(c.id, "check the post", { params: { fields: "status_code" }, token: o.token, signal: o.signal });
    if (s.status_code === "FINISHED") break;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new AppError("upstream", "Instagram couldn't process the video.", { retryable: false });
    o.onStep(`Instagram is processing the video (${s.status_code ?? "queued"})`, 0.3 + i * 0.015);
    await pause(4000, o.signal);
    if (i === 29) return { id: c.id, status: "processing" };
  }
  o.onStep("Publishing", 0.9);
  const m = await graph<{ id: string }>(`${o.userId}/media_publish`, "publish the post", { method: "POST", params: { creation_id: c.id }, token: o.token, signal: o.signal });
  const p = await graph<{ permalink?: string }>(m.id, "get the post link", { params: { fields: "permalink" }, token: o.token, signal: o.signal }).catch(() => ({ permalink: undefined }));
  return { id: m.id, status: "published", url: p.permalink };
}

/** Wait for an Instagram container to finish processing; false if it's still going after ~2 minutes. */
async function finished(id: string, what: string, o: { token: string; onStep: Step; at: number; signal?: AbortSignal }) {
  for (let i = 0; i < 30; i++) {
    const s = await graph<{ status_code?: string }>(id, "check the post", { params: { fields: "status_code" }, token: o.token, signal: o.signal });
    if (s.status_code === "FINISHED") return true;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new AppError("upstream", `Instagram couldn't process ${what}.`, { retryable: false });
    o.onStep(`Instagram is processing ${what} (${s.status_code ?? "queued"})`, o.at + Math.min(0.3, i * 0.015));
    await pause(4000, o.signal);
  }
  return false;
}

/**
 * Photos on Instagram: one image, or a carousel of up to 10 (a container per image, then one for the
 * carousel) → wait until FINISHED → publish. Images must be public JPEG URLs.
 * https://developers.facebook.com/docs/instagram-platform/content-publishing
 */
export async function publishInstagramPhotos(o: { userId: string; token: string; images: string[]; caption: string; onStep: Step; signal?: AbortSignal }): Promise<PublishResult> {
  if (!o.images.length || o.images.length > 10) throw new AppError("bad_request", "Instagram takes 1 to 10 images in a post.", { retryable: false });
  const post = (params: Record<string, string>, what: string) => graph<{ id: string }>(`${o.userId}/media`, what, { method: "POST", params, token: o.token, signal: o.signal });
  let creation: string;
  if (o.images.length === 1) {
    o.onStep("Sending the image to Instagram", 0.2);
    creation = (await post({ image_url: o.images[0], caption: o.caption }, "create the post")).id;
  } else {
    const children: string[] = [];
    for (const [i, image_url] of o.images.entries()) {
      o.onStep(`Sending slide ${i + 1} of ${o.images.length}`, 0.1 + (i / o.images.length) * 0.4);
      children.push((await post({ image_url, is_carousel_item: "true" }, `add slide ${i + 1}`)).id);
    }
    creation = (await post({ media_type: "CAROUSEL", children: children.join(","), caption: o.caption }, "create the carousel")).id;
  }
  if (!(await finished(creation, o.images.length > 1 ? "the carousel" : "the image", { token: o.token, onStep: o.onStep, at: 0.55, signal: o.signal }))) return { id: creation, status: "processing" };
  o.onStep("Publishing", 0.9);
  const m = await graph<{ id: string }>(`${o.userId}/media_publish`, "publish the post", { method: "POST", params: { creation_id: creation }, token: o.token, signal: o.signal });
  const p = await graph<{ permalink?: string }>(m.id, "get the post link", { params: { fields: "permalink" }, token: o.token, signal: o.signal }).catch(() => ({ permalink: undefined }));
  return { id: m.id, status: "published", url: p.permalink };
}

/**
 * Photos on a Facebook Page: each image uploaded unpublished, then one post that carries them all,
 * published or kept as an unpublished post only Page admins see.
 * https://developers.facebook.com/docs/pages-api/posts#publish-photos
 */
export async function publishFacebookPhotos(o: { pageId: string; token: string; images: string[]; message: string; draft: boolean; onStep: Step; signal?: AbortSignal }): Promise<PublishResult> {
  const ids: string[] = [];
  for (const [i, url] of o.images.entries()) {
    o.onStep(`Uploading image ${i + 1} of ${o.images.length}`, 0.1 + (i / o.images.length) * 0.6);
    ids.push((await graph<{ id: string }>(`${o.pageId}/photos`, `upload image ${i + 1}`, { method: "POST", params: { url, published: "false" }, token: o.token, signal: o.signal })).id);
  }
  o.onStep(o.draft ? "Saving as an unpublished post" : "Publishing", 0.8);
  const attached = Object.fromEntries(ids.map((id, i) => [`attached_media[${i}]`, JSON.stringify({ media_fbid: id })]));
  const post = await graph<{ id: string }>(`${o.pageId}/feed`, o.draft ? "save the post" : "publish the post", {
    method: "POST",
    params: { message: o.message, published: o.draft ? "false" : "true", ...attached },
    token: o.token,
    signal: o.signal,
  });
  const p = await graph<{ permalink_url?: string }>(post.id, "get the post link", { params: { fields: "permalink_url" }, token: o.token, signal: o.signal }).catch(() => ({ permalink_url: undefined }));
  return { id: post.id, status: o.draft ? "draft" : "published", url: p.permalink_url };
}

/* ------------------------------------------------------------------ */
/* Insights: recent posts and their public counts                      */
/* ------------------------------------------------------------------ */

type Counted = { summary?: { total_count?: number } };
const count = (c?: Counted) => c?.summary?.total_count ?? 0;

/**
 * A Page's followers and recent posts with reactions, comments and shares. Needs only
 * pages_read_engagement (in the Facebook login config); views would need read_insights.
 */
export async function facebookPosts(pageId: string, token: string, signal?: AbortSignal) {
  const [page, posts] = await Promise.all([
    graph<{ name: string; followers_count?: number; fan_count?: number }>(pageId, "read the Page", { params: { fields: "name,followers_count,fan_count" }, token, signal }),
    graph<{ data: { id: string; message?: string; created_time?: string; permalink_url?: string; full_picture?: string; reactions?: Counted; comments?: Counted; shares?: { count?: number } }[] }>(
      `${pageId}/posts`,
      "read the Page's posts",
      { params: { fields: "id,message,created_time,permalink_url,full_picture,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares", limit: "20" }, token, signal },
    ),
  ]);
  return {
    name: page.name,
    followers: page.followers_count ?? page.fan_count,
    posts: posts.data.map((p) => ({ id: p.id, caption: p.message ?? "", at: p.created_time, url: p.permalink_url, cover: p.full_picture, likes: count(p.reactions), comments: count(p.comments), shares: p.shares?.count ?? 0 })),
  };
}

/** An Instagram professional account's followers and recent media with likes and comments (instagram_basic). */
export async function instagramPosts(userId: string, token: string, signal?: AbortSignal) {
  const [me, media] = await Promise.all([
    graph<{ username: string; followers_count?: number }>(userId, "read the Instagram account", { params: { fields: "username,followers_count" }, token, signal }),
    graph<{ data: { id: string; caption?: string; timestamp?: string; permalink?: string; thumbnail_url?: string; media_url?: string; media_type?: string; like_count?: number; comments_count?: number }[] }>(
      `${userId}/media`,
      "read the Instagram posts",
      { params: { fields: "id,caption,timestamp,permalink,thumbnail_url,media_url,media_type,like_count,comments_count", limit: "20" }, token, signal },
    ),
  ]);
  return {
    name: `@${me.username}`,
    followers: me.followers_count,
    posts: media.data.map((m) => ({ id: m.id, caption: m.caption ?? "", at: m.timestamp, url: m.permalink, cover: m.thumbnail_url ?? (m.media_type === "IMAGE" ? m.media_url : undefined), likes: m.like_count ?? 0, comments: m.comments_count ?? 0, shares: 0 })),
  };
}

type DiscoveredMedia = { id: string; caption?: string; timestamp?: string; permalink?: string; thumbnail_url?: string; media_url?: string; media_type?: string; like_count?: number; comments_count?: number; view_count?: number };

/**
 * Another Instagram business or creator account's public numbers, through the user's own linked
 * account (business discovery). Needs the app's business discovery permission.
 */
export async function instagramDiscovery(userId: string, token: string, username: string, signal?: AbortSignal) {
  const fields = `business_discovery.username(${username}){username,followers_count,media.limit(25){id,caption,timestamp,permalink,thumbnail_url,media_url,media_type,like_count,comments_count,view_count}}`;
  const { business_discovery: b } = await graph<{ business_discovery: { username: string; followers_count?: number; media?: { data: DiscoveredMedia[] } } }>(userId, `look up @${username} on Instagram`, {
    params: { fields },
    token,
    signal,
  });
  return { username: b.username, followers: b.followers_count, media: b.media?.data ?? [] };
}

/* ------------------------------------------------------------------ */
/* Comments: read them, answer one                                     */
/* ------------------------------------------------------------------ */

/** A top-level comment on one of the account's posts. `answered` is true once the account replied under it. */
export type SocialComment = { id: string; postId: string; postUrl?: string; post: string; postedAt?: string; author: string; mine: boolean; text: string; at?: string; likes: number; answered: boolean };

type IgComment = { id: string; text?: string; timestamp?: string; username?: string; like_count?: number; replies?: { data: { username?: string }[] } };

/**
 * Comments on an Instagram account's recent posts, with whether the account already answered.
 * Needs instagram_manage_comments on the Instagram configuration.
 * https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-media/comments
 */
export async function instagramComments(userId: string, username: string, token: string, o: { posts?: number; signal?: AbortSignal } = {}): Promise<SocialComment[]> {
  const fields = "id,caption,permalink,timestamp,comments.limit(25){id,text,timestamp,username,like_count,replies.limit(20){username}}";
  const { data } = await graph<{ data: { id: string; caption?: string; permalink?: string; timestamp?: string; comments?: { data: IgComment[] } }[] }>(`${userId}/media`, "read the Instagram comments", {
    params: { fields, limit: String(o.posts ?? 8) },
    token,
    signal: o.signal,
  });
  const me = username.replace(/^@/, "").toLowerCase();
  return data.flatMap((m) =>
    (m.comments?.data ?? []).map((c) => ({
      id: c.id,
      postId: m.id,
      postUrl: m.permalink,
      post: m.caption ?? "",
      postedAt: m.timestamp,
      author: c.username ?? "someone",
      mine: c.username?.toLowerCase() === me,
      text: c.text ?? "",
      at: c.timestamp,
      likes: c.like_count ?? 0,
      answered: (c.replies?.data ?? []).some((r) => r.username?.toLowerCase() === me),
    })),
  );
}

type FbComment = { id: string; message?: string; created_time?: string; from?: { id: string; name?: string }; like_count?: number; comments?: { data: { from?: { id: string } }[] } };

/**
 * Top-level comments on a Page's recent posts. Who wrote a comment needs pages_read_user_content;
 * without it Meta leaves the author out, and the comment still shows.
 */
export async function facebookComments(pageId: string, token: string, o: { posts?: number; signal?: AbortSignal } = {}): Promise<SocialComment[]> {
  const fields = "id,message,permalink_url,created_time,comments.limit(25).filter(toplevel){id,message,created_time,from,like_count,comments.limit(20){from}}";
  const { data } = await graph<{ data: { id: string; message?: string; permalink_url?: string; created_time?: string; comments?: { data: FbComment[] } }[] }>(`${pageId}/posts`, "read the Page's comments", {
    params: { fields, limit: String(o.posts ?? 8) },
    token,
    signal: o.signal,
  });
  return data.flatMap((p) =>
    (p.comments?.data ?? []).map((c) => ({
      id: c.id,
      postId: p.id,
      postUrl: p.permalink_url,
      post: p.message ?? "",
      postedAt: p.created_time,
      author: c.from?.name ?? "someone",
      mine: c.from?.id === pageId,
      text: c.message ?? "",
      at: c.created_time,
      likes: c.like_count ?? 0,
      answered: (c.comments?.data ?? []).some((r) => r.from?.id === pageId),
    })),
  );
}

/**
 * Answer one comment, publicly, as the account. Instagram needs instagram_manage_comments, a Page
 * needs pages_manage_engagement.
 */
export async function replyToComment(o: { platform: SocialPlatform; commentId: string; message: string; token: string; signal?: AbortSignal }) {
  const path = o.platform === "instagram" ? `${o.commentId}/replies` : `${o.commentId}/comments`;
  const r = await graph<{ id: string }>(path, "post the reply", { method: "POST", params: { message: o.message }, token: o.token, signal: o.signal });
  return { id: r.id };
}

/* ------------------------------------------------------------------ */
/* Did it go out?                                                      */
/* ------------------------------------------------------------------ */

const sameText = (a: string | undefined, b: string) => !!a && a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/** A post on this Instagram account with exactly this caption, made since `since`, or null if there's none. */
export async function findInstagramPost(o: { userId: string; token: string; caption: string; since: Date; signal?: AbortSignal }) {
  const r = await graph<{ data: { id: string; caption?: string; permalink?: string; timestamp?: string }[] }>(`${o.userId}/media`, "check recent posts", {
    params: { fields: "id,caption,permalink,timestamp", limit: "10" },
    token: o.token,
    signal: o.signal,
  });
  const hit = r.data.find((m) => sameText(m.caption, o.caption) && (!m.timestamp || new Date(m.timestamp).getTime() >= o.since.getTime() - 60_000));
  return hit ? { id: hit.id, url: hit.permalink } : null;
}

/** A published post on this Page with exactly this text, made since `since`, or null if there's none. */
export async function findFacebookPost(o: { pageId: string; token: string; caption: string; since: Date; signal?: AbortSignal }) {
  const r = await graph<{ data: { id: string; message?: string; permalink_url?: string; created_time?: string }[] }>(`${o.pageId}/published_posts`, "check recent posts", {
    params: { fields: "id,message,permalink_url,created_time", limit: "10" },
    token: o.token,
    signal: o.signal,
  });
  const hit = r.data.find((m) => sameText(m.message, o.caption) && (!m.created_time || new Date(m.created_time).getTime() >= o.since.getTime() - 60_000));
  return hit ? { id: hit.id, url: hit.permalink_url } : null;
}
