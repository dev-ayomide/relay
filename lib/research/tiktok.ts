import "server-only";
import { z } from "zod";
import { env } from "@/lib/env";
import { fetchOrThrow, RelayError } from "@/lib/errors";

/**
 * Top TikTok posts for a set of hashtags, via Apify's TikTok scraper (clockworks/tiktok-scraper).
 * One synchronous actor run; about 15-30 s for a few dozen posts. We keep only the fields we use,
 * validated, so a change in the scraper's output fails loudly here and not in the UI.
 */

const ACTOR = "clockworks~tiktok-scraper";

const rawPost = z.object({
  id: z.string(),
  text: z.string().default(""),
  playCount: z.number().default(0),
  diggCount: z.number().default(0),
  commentCount: z.number().default(0),
  shareCount: z.number().default(0),
  collectCount: z.number().optional(),
  webVideoUrl: z.string().url().optional(),
  isAd: z.boolean().optional(),
  isSlideshow: z.boolean().optional(),
  authorMeta: z.object({ name: z.string(), fans: z.number().optional() }).partial().optional(),
  videoMeta: z.object({ duration: z.number().optional(), coverUrl: z.string().optional() }).partial().optional(),
});

export type TikTokPost = {
  id: string;
  caption: string;
  author: string;
  followers?: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  seconds: number;
  cover?: string;
  url?: string;
};

export async function topTikToks(hashtags: string[], opts: { perTag?: number; signal?: AbortSignal } = {}): Promise<TikTokPost[]> {
  if (!env.apifyToken) throw new RelayError("not_configured", "Niche research isn't set up on this server (no Apify token).", { retryable: false });
  const tags = hashtags.map((h) => h.replace(/^#/, "").trim()).filter(Boolean).slice(0, 3);
  if (!tags.length) throw new RelayError("bad_request", "Give me at least one hashtag to search.");

  const res = await fetchOrThrow("Apify", `https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?timeout=110&memory=1024`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.apifyToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      hashtags: tags,
      resultsPerPage: opts.perTag ?? 12,
      shouldDownloadVideos: false,
      shouldDownloadCovers: false,
      shouldDownloadSubtitles: false,
      shouldDownloadSlideshowImages: false,
    }),
    timeoutMs: 120_000,
    signal: opts.signal,
  });

  const items = z.array(z.unknown()).safeParse(await res.json().catch(() => null));
  if (!items.success) throw new RelayError("upstream", "The TikTok scraper returned something unexpected.");

  const seen = new Set<string>();
  const posts: TikTokPost[] = [];
  for (const item of items.data) {
    const p = rawPost.safeParse(item);
    if (!p.success || p.data.isAd || seen.has(p.data.id)) continue;
    seen.add(p.data.id);
    posts.push({
      id: p.data.id,
      caption: p.data.text,
      author: p.data.authorMeta?.name ?? "unknown",
      followers: p.data.authorMeta?.fans,
      views: p.data.playCount,
      likes: p.data.diggCount,
      comments: p.data.commentCount,
      shares: p.data.shareCount,
      saves: p.data.collectCount ?? 0,
      seconds: p.data.videoMeta?.duration ?? 0,
      cover: p.data.videoMeta?.coverUrl,
      url: p.data.webVideoUrl,
    });
  }
  if (!posts.length) throw new RelayError("upstream", `No public TikToks found for #${tags.join(", #")}.`, { retryable: false });
  return posts.sort((a, b) => b.views - a.views);
}
