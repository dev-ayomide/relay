import { list, put } from "@vercel/blob";
import { env } from "@/config/env";
import { fetchOrThrow } from "@/integrations/request";
import { optional } from "@/utils/attempt";
import type { TikTokPost } from "./tiktok";

/**
 * The last good scrape for a set of hashtags, so research still works when the scraper is down or
 * out of credit. Kept in memory and, when Vercel Blob is set up, in Blob (survives cold starts).
 * Public TikTok stats only; nothing about the user.
 */
type Snapshot = { at: string; posts: TikTokPost[] };

const memory = new Map<string, Snapshot>();
const keyFor = (tags: string[]) => tags.map((t) => t.toLowerCase().replace(/[^a-z0-9_]/g, "")).filter(Boolean).sort().join("+") || "none";
const pathFor = (tags: string[]) => `research/${keyFor(tags)}.json`;

export async function saveScrape(tags: string[], posts: TikTokPost[]) {
  const snap: Snapshot = { at: new Date().toISOString(), posts };
  memory.set(keyFor(tags), snap);
  if (!env.blobToken) return;
  await optional("Caching research", () =>
    put(pathFor(tags), JSON.stringify(snap), { access: "public", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60 }),
  );
}

export async function lastScrape(tags: string[]): Promise<Snapshot | undefined> {
  const hit = memory.get(keyFor(tags));
  if (hit || !env.blobToken) return hit;
  return optional("Reading cached research", async () => {
    const { blobs } = await list({ prefix: pathFor(tags), limit: 1 });
    if (!blobs[0]) return undefined;
    const res = await fetchOrThrow("Vercel Blob", `${blobs[0].url}?v=${blobs[0].uploadedAt.getTime()}`, { timeoutMs: 10_000 });
    const snap = (await res.json()) as Snapshot;
    return Array.isArray(snap?.posts) && snap.posts.length ? snap : undefined;
  });
}
