import { z } from "zod";
import { env } from "@/config/env";
import { AppError } from "@/http/errors";
import { fetchOrThrow } from "@/integrations/request";

/**
 * Top TikTok posts for a set of hashtags, via Apify's TikTok scraper (clockworks/tiktok-scraper).
 * One synchronous actor run; about 15-30 s for a few dozen posts. We keep only the fields we use,
 * validated, so a change in the scraper's output fails loudly here and not in the UI.
 */

const ACTOR = "clockworks~tiktok-scraper";

const rawPost = z.object({
  id: z.string(),
  text: z.string().default(""),
  playCount: z.number().optional(),
  diggCount: z.number().optional(),
  commentCount: z.number().optional(),
  shareCount: z.number().optional(),
  collectCount: z.number().optional(),
  webVideoUrl: z.string().url().optional(),
  createTimeISO: z.string().optional(),
  isAd: z.boolean().optional(),
  isSlideshow: z.boolean().optional(),
  isPinned: z.boolean().optional(),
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
  /** When it was posted (ISO), if the scraper said. */
  at?: string;
  slideshow?: boolean;
  /** The counts as the scraper gave them: one it left out stays out, where the fields above read 0. */
  counts: { views?: number; likes?: number; comments?: number; shares?: number };
};

export async function topTikToks(hashtags: string[], opts: { perTag?: number; signal?: AbortSignal } = {}): Promise<TikTokPost[]> {
  const tags = hashtags.map((h) => h.replace(/^#/, "").trim()).filter(Boolean).slice(0, 3);
  if (!tags.length) throw new AppError("bad_request", "Give me at least one hashtag to search.");
  const posts = await scrape({ hashtags: tags, resultsPerPage: opts.perTag ?? 12 }, opts.signal);
  if (!posts.length) throw new AppError("upstream", `No public TikToks found for #${tags.join(", #")}.`, { retryable: false });
  return posts.sort((a, b) => b.views - a.views);
}

/** Top TikToks for a search phrase, as TikTok's own search ranks them. */
export async function searchTikToks(query: string, opts: { count?: number; signal?: AbortSignal } = {}): Promise<TikTokPost[]> {
  const q = query.trim().slice(0, 100);
  if (!q) throw new AppError("bad_request", "Give me something to search for on TikTok.");
  return scrape({ searchQueries: [q], resultsPerPage: opts.count ?? 20, searchSection: "/video" }, opts.signal);
}

/** One TikTok post by its link. */
export async function tiktokPost(url: string, signal?: AbortSignal): Promise<TikTokPost[]> {
  if (!/^https:\/\/(www\.|vm\.|vt\.)?tiktok\.com\//i.test(url)) throw new AppError("bad_request", "That isn't a TikTok link.");
  return scrape({ postURLs: [url], resultsPerPage: 1 }, signal, { keepAds: true });
}

/** A public TikTok account's latest posts (newest first). Private or missing accounts return none. */
export async function profileTikToks(handle: string, opts: { count?: number; signal?: AbortSignal } = {}): Promise<TikTokPost[]> {
  const name = normalizeHandle(handle);
  if (!name) throw new AppError("bad_request", "That doesn't look like a TikTok handle.");
  // Keep ads: a brand's own posts are usually flagged as branded content, and they're what we're measuring.
  // Drop pinned posts: they're old hits kept on top, not recent performance.
  const posts = await scrape({ profiles: [name], resultsPerPage: opts.count ?? 20, profileScrapeSections: ["videos"], profileSorting: "latest" }, opts.signal, { keepAds: true, dropPinned: true });
  return posts.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
}

/** "@Name", "tiktok.com/@name/video/1" or "name" → "name"; "" if it can't be a handle. */
export function normalizeHandle(input: string) {
  const s = input.trim();
  const fromLink = s.match(/tiktok\.com\/@([^/?#\s]+)/i);
  const name = fromLink ? fromLink[1] : s.replace(/^@/, "");
  return /^[A-Za-z0-9_.]{2,24}$/.test(name) ? name.toLowerCase() : "";
}

async function scrape(input: Record<string, unknown>, signal?: AbortSignal, o: { keepAds?: boolean; dropPinned?: boolean } = {}): Promise<TikTokPost[]> {
  if (!env.apifyToken) throw new AppError("not_configured", "TikTok research isn't set up on this server (no Apify token).");
  const res = await fetchOrThrow("Apify", `https://api.apify.com/v2/acts/${ACTOR}/run-sync-get-dataset-items?timeout=110&memory=1024`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.apifyToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      ...input,
      shouldDownloadVideos: false,
      shouldDownloadCovers: false,
      shouldDownloadSubtitles: false,
      shouldDownloadSlideshowImages: false,
    }),
    timeoutMs: 120_000,
    signal,
  });

  const items = z.array(z.unknown()).safeParse(await res.json().catch(() => null));
  if (!items.success) throw new AppError("upstream", "The TikTok scraper returned something unexpected.");

  const seen = new Set<string>();
  const posts: TikTokPost[] = [];
  for (const item of items.data) {
    const p = rawPost.safeParse(item);
    if (!p.success || (p.data.isAd && !o.keepAds) || (p.data.isPinned && o.dropPinned) || seen.has(p.data.id)) continue;
    seen.add(p.data.id);
    posts.push({
      id: p.data.id,
      caption: p.data.text,
      author: p.data.authorMeta?.name ?? "unknown",
      followers: p.data.authorMeta?.fans,
      views: p.data.playCount ?? 0,
      likes: p.data.diggCount ?? 0,
      comments: p.data.commentCount ?? 0,
      shares: p.data.shareCount ?? 0,
      saves: p.data.collectCount ?? 0,
      seconds: p.data.videoMeta?.duration ?? 0,
      cover: p.data.videoMeta?.coverUrl,
      url: p.data.webVideoUrl,
      at: p.data.createTimeISO,
      slideshow: p.data.isSlideshow,
      counts: { views: p.data.playCount, likes: p.data.diggCount, comments: p.data.commentCount, shares: p.data.shareCount },
    });
  }
  return posts;
}
