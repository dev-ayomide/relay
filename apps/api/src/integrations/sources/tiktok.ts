import { env } from "@/config/env";
import { normalizeHandle, profileTikToks, searchTikToks, tiktokPost, topTikToks, type TikTokPost } from "./tiktok-scraper";
import { median, type SourceAdapter, type SourcePost } from "./types";

const toSource = (p: TikTokPost, accountMedian?: number): SourcePost => ({
  platform: "tiktok",
  id: p.id,
  url: p.url ?? `https://www.tiktok.com/@${p.author}/video/${p.id}`,
  author: p.author,
  text: p.caption,
  format: p.slideshow ? "carousel" : "video",
  postedAt: p.at ?? "",
  counts: p.counts,
  accountMedian,
  followers: p.followers,
  cover: p.cover,
  seconds: p.seconds || undefined,
  videoId: p.id,
});

/**
 * TikTok through Apify. Topic search reads TikTok's own search plus any hashtags; an account read
 * gives that account's median views, so its posts can be ranked against its own normal. Topic posts
 * come from many accounts, and reading each one's history would be a scrape apiece, so those are
 * ranked against their follower count instead.
 */
export const tiktok: SourceAdapter = {
  platform: "tiktok",
  supports: ["topic", "account", "post"],
  unavailable: () => (env.apifyToken ? undefined : "TikTok research isn't set up on this server (no Apify token)."),
  freshHours: 12,
  async fetch({ about, query, hashtags, signal }) {
    if (about === "post") return (await tiktokPost(query, signal)).map((p) => toSource(p));
    if (about === "account") {
      const posts = await profileTikToks(normalizeHandle(query) || query, { count: 20, signal });
      const normal = median(posts.map((p) => p.counts.views ?? NaN));
      return posts.map((p) => toSource(p, normal));
    }
    const [searched, tagged] = await Promise.all([
      searchTikToks(query, { count: 20, signal }),
      hashtags?.length ? topTikToks(hashtags, { perTag: 10, signal }).catch(() => []) : Promise.resolve([]),
    ]);
    const seen = new Set<string>();
    return [...searched, ...tagged].filter((p) => !seen.has(p.id) && seen.add(p.id)).map((p) => toSource(p));
  },
};
