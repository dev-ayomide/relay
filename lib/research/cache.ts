import "server-only";
import { list, put } from "@vercel/blob";
import { env } from "@/lib/env";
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
  await put(pathFor(tags), JSON.stringify(snap), { access: "public", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60 }).catch((e) =>
    console.warn("[relay] couldn't cache research", e),
  );
}

export async function lastScrape(tags: string[]): Promise<Snapshot | null> {
  const hit = memory.get(keyFor(tags));
  if (hit) return hit;
  if (!env.blobToken) return null;
  try {
    const { blobs } = await list({ prefix: pathFor(tags), limit: 1 });
    if (!blobs[0]) return null;
    const res = await fetch(`${blobs[0].url}?v=${blobs[0].uploadedAt.getTime()}`, { signal: AbortSignal.timeout(10_000) });
    const snap = (await res.json()) as Snapshot;
    return Array.isArray(snap?.posts) && snap.posts.length ? snap : null;
  } catch (e) {
    console.warn("[relay] couldn't read cached research", e);
    return null;
  }
}
