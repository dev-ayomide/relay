import type { Source } from "@relay/shared/schemas";
import type { SourceStatus } from "@relay/shared/ui";
import { logger } from "@/config/logger";
import { errorDetails, reportError } from "@/http/errors";
import type { About, Lookup, SourceAdapter, SourcePost } from "@/integrations/sources";
import { ResearchRepository } from "./repository";

export const tagsOf = (hashtags?: string[]) => [...new Set((hashtags ?? []).map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, "")).filter(Boolean))].slice(0, 3).sort();

/** One cache key per search, so the same search from any workspace shares a result. */
export function keyFor(about: About, query: string, hashtags?: string[]) {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 200);
  const tags = about === "topic" ? tagsOf(hashtags) : [];
  return tags.length ? `${q} #${tags.join(" #")}` : q;
}

export type Gathered = { posts: SourcePost[]; statuses: SourceStatus[] };

export class ResearchService {
  constructor(private readonly repo = new ResearchRepository()) {}

  /**
   * Asks every platform that can answer, at once. A fresh saved result is used as is; otherwise the
   * platform is asked, and if it fails, the last saved result (however old) stands in and the
   * status says when it's from. A platform that can't help says why, rather than being left out.
   */
  gather = async (adapters: SourceAdapter[], l: Lookup): Promise<Gathered> => {
    const results = await Promise.all(adapters.map((a) => this.one(a, l)));
    return { posts: results.flatMap((r) => r.posts), statuses: results.map((r) => r.status) };
  };

  private one = async (a: SourceAdapter, l: Lookup): Promise<{ posts: SourcePost[]; status: SourceStatus }> => {
    const platform: Source = a.platform;
    if (!a.supports.includes(l.about)) return { posts: [], status: { platform, found: 0, error: `${label(platform)} research can't look up a ${l.about} yet.` } };
    const why = a.unavailable();
    if (why) return { posts: [], status: { platform, found: 0, error: why } };

    const key = { platform, about: l.about, query: keyFor(l.about, l.query, platform === "tiktok" ? l.hashtags : undefined) };
    const saved = await this.repo.find(key).catch(() => undefined);
    if (saved?.fresh) return { posts: saved.posts, status: { platform, found: saved.posts.length, ranked: basis(saved.posts) } };

    try {
      const posts = await a.fetch({ ...l, hashtags: platform === "tiktok" ? tagsOf(l.hashtags) : undefined });
      await this.repo.save(key, posts, a.freshHours).catch((e) => logger.warn("Couldn't save research", { platform, error: errorDetails(e) }));
      return { posts, status: { platform, found: posts.length, ranked: basis(posts) } };
    } catch (e) {
      l.signal?.throwIfAborted();
      const message = reportError(`${label(platform)} research failed`, e).message;
      if (saved?.posts.length) return { posts: saved.posts, status: { platform, found: saved.posts.length, ranked: basis(saved.posts), cached: saved.fetchedAt.toISOString(), error: message } };
      return { posts: [], status: { platform, found: 0, error: message } };
    }
  };

  latestForHashtags = (tags: string[], platform?: string) => this.repo.latestForHashtags(tagsOf(tags), platform);
}

export const label = (p: Source) => ({ tiktok: "TikTok", youtube: "YouTube", bluesky: "Bluesky", instagram: "Instagram" })[p];

function basis(posts: SourcePost[]): SourceStatus["ranked"] {
  if (!posts.length) return undefined;
  const own = posts.filter((p) => p.accountMedian).length;
  return own === posts.length ? "account" : own === 0 ? "followers" : "mixed";
}
