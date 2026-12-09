import { AppError } from "@/http/errors";
import { fetchOrThrow } from "@/integrations/request";
import { median, type SourceAdapter, type SourcePost } from "./types";

/**
 * Bluesky's public AppView: no login or key. It gives likes, reposts, replies and quotes, but no
 * views, so Bluesky posts are ranked by likes. (public.api.bsky.app refuses some server traffic;
 * api.bsky.app serves the same public endpoints.)
 */
const API = "https://api.bsky.app/xrpc";
const DAYS = 90;
const NORMAL_FOR = 10;

type Embed = { $type?: string; images?: { thumb?: string }[]; thumbnail?: string; media?: Embed };
type Post = {
  uri: string;
  author: { did: string; handle: string; displayName?: string };
  record: { text?: string; createdAt?: string };
  embed?: Embed;
  likeCount?: number;
  repostCount?: number;
  replyCount?: number;
  quoteCount?: number;
  indexedAt?: string;
};
type FeedItem = { post: Post; reason?: unknown };

async function xrpc<T>(method: string, params: Record<string, string>, what: string, signal?: AbortSignal): Promise<T> {
  const res = await fetchOrThrow("Bluesky", `${API}/${method}?${new URLSearchParams(params)}`, { what, timeoutMs: 15_000, signal });
  return (await res.json()) as T;
}

function format(e?: Embed): SourcePost["format"] {
  const inner = e?.media ?? e;
  if (inner?.$type?.startsWith("app.bsky.embed.video")) return "video";
  if (inner?.$type?.startsWith("app.bsky.embed.images")) return (inner.images?.length ?? 0) > 1 ? "carousel" : "image";
  return "text";
}

function toSource(p: Post, followers?: number, normal?: number): SourcePost {
  const inner = p.embed?.media ?? p.embed;
  return {
    platform: "bluesky",
    id: p.uri,
    url: `https://bsky.app/profile/${p.author.handle}/post/${p.uri.split("/").pop()}`,
    author: p.author.handle,
    text: p.record.text ?? "",
    format: format(p.embed),
    postedAt: p.record.createdAt ?? p.indexedAt ?? "",
    counts: { likes: p.likeCount, comments: p.replyCount, shares: p.repostCount === undefined ? undefined : p.repostCount + (p.quoteCount ?? 0) },
    accountMedian: normal,
    followers,
    cover: inner?.images?.[0]?.thumb ?? inner?.thumbnail,
  };
}

/** Median likes on an account's own recent posts (no reposts or replies). */
async function likesNormal(actor: string, signal?: AbortSignal) {
  const { feed } = await xrpc<{ feed: FeedItem[] }>("app.bsky.feed.getAuthorFeed", { actor, limit: "30", filter: "posts_no_replies" }, "read an account's posts", signal);
  return median(feed.filter((f) => !f.reason).map((f) => f.post.likeCount ?? NaN));
}

async function withAccounts(posts: Post[], signal?: AbortSignal) {
  const authors = [...new Set(posts.map((p) => p.author.did))];
  const profiles = new Map<string, number | undefined>();
  for (let i = 0; i < authors.length; i += 25) {
    const qs = new URLSearchParams();
    authors.slice(i, i + 25).forEach((a) => qs.append("actors", a));
    const res = await fetchOrThrow("Bluesky", `${API}/app.bsky.actor.getProfiles?${qs}`, { what: "read profiles", timeoutMs: 15_000, signal });
    for (const p of ((await res.json()) as { profiles: { did: string; followersCount?: number }[] }).profiles) profiles.set(p.did, p.followersCount);
  }
  // Only the accounts behind the most-liked posts: one feed read each.
  const top = [...new Set([...posts].sort((a, b) => (b.likeCount ?? 0) - (a.likeCount ?? 0)).map((p) => p.author.did))].slice(0, NORMAL_FOR);
  const normals = new Map(await Promise.all(top.map(async (did) => [did, await likesNormal(did, signal).catch(() => undefined)] as const)));
  return posts.map((p) => toSource(p, profiles.get(p.author.did), normals.get(p.author.did)));
}

/** "https://bsky.app/profile/alice.bsky.social/post/3k…" → its at:// uri, resolving the handle. */
async function uriFrom(url: string, signal?: AbortSignal) {
  const m = url.match(/bsky\.app\/profile\/([^/]+)\/post\/([\w]+)/i);
  if (!m) throw new AppError("bad_request", "That isn't a Bluesky post link.");
  const did = m[1].startsWith("did:") ? m[1] : (await xrpc<{ did: string }>("app.bsky.actor.getProfile", { actor: m[1] }, "find the account", signal)).did;
  return `at://${did}/app.bsky.feed.post/${m[2]}`;
}

export const bluesky: SourceAdapter = {
  platform: "bluesky",
  supports: ["topic", "account", "post"],
  unavailable: () => undefined,
  freshHours: 6,
  async fetch({ about, query, signal }) {
    if (about === "post") {
      const { posts } = await xrpc<{ posts: Post[] }>("app.bsky.feed.getPosts", { uris: await uriFrom(query, signal) }, "read the post", signal);
      return withAccounts(posts, signal);
    }
    if (about === "account") {
      const actor = query.trim().replace(/^https?:\/\/bsky\.app\/profile\//i, "").replace(/^@/, "").split(/[/?#]/)[0];
      const [{ feed }, profile] = await Promise.all([
        xrpc<{ feed: FeedItem[] }>("app.bsky.feed.getAuthorFeed", { actor, limit: "30", filter: "posts_no_replies" }, "read the account's posts", signal),
        xrpc<{ followersCount?: number }>("app.bsky.actor.getProfile", { actor }, "read the account", signal),
      ]);
      const own = feed.filter((f) => !f.reason).map((f) => f.post);
      const normal = median(own.map((p) => p.likeCount ?? NaN));
      return own.map((p) => toSource(p, profile.followersCount, normal));
    }
    const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
    const { posts } = await xrpc<{ posts: Post[] }>("app.bsky.feed.searchPosts", { q: query, sort: "top", limit: "30", since }, "search posts", signal);
    return withAccounts(posts, signal);
  },
};
