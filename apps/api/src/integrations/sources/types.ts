import type { Source } from "@relay/shared/schemas";

export type About = "topic" | "account" | "post";

/**
 * A public post, the same shape from every platform. A count the platform doesn't give stays
 * undefined, never 0, so "no views" can't be mistaken for "nobody watched".
 */
export type SourcePost = {
  platform: Source;
  id: string;
  url: string;
  author: string;
  text: string;
  format: "video" | "carousel" | "image" | "text";
  postedAt: string;
  counts: { views?: number; likes?: number; comments?: number; shares?: number };
  /** The account's median for the same count over its recent posts, when we could read them. */
  accountMedian?: number;
  followers?: number;
  cover?: string;
  seconds?: number;
  /** TikTok or YouTube video id, for the embedded player. */
  videoId?: string;
};

export type Lookup = {
  about: About;
  /** Topic words, a handle, or a post link. */
  query: string;
  /** TikTok only: hashtags to search as well as the words. */
  hashtags?: string[];
  signal?: AbortSignal;
};

export type SourceAdapter = {
  platform: Source;
  supports: About[];
  /** Why this source can't be used right now (no key, no linked account), or undefined if it can. */
  unavailable: () => string | undefined;
  /** How long a result stays fresh in the shared cache. */
  freshHours: number;
  fetch: (l: Lookup) => Promise<SourcePost[]>;
};

export const median = (xs: number[]) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return undefined;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** The count a post is ranked by: views where the platform shares them, otherwise likes. */
export const headline = (p: Pick<SourcePost, "counts">) => (p.counts.views !== undefined ? ("views" as const) : ("likes" as const));
