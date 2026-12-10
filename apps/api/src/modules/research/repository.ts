import { and, desc, eq, gt, like, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { researchSnapshot } from "@/db/schema";
import type { SourcePost } from "@/integrations/sources";

type Key = { platform: string; about: string; query: string };
export type Snapshot = { posts: SourcePost[]; fetchedAt: Date; fresh: boolean };

const where = (k: Key) => and(eq(researchSnapshot.platform, k.platform), eq(researchSnapshot.about, k.about), eq(researchSnapshot.query, k.query));

export class ResearchRepository {
  /** The saved result for this search; `fresh` says whether it's still within its time. */
  find = async (k: Key): Promise<Snapshot | undefined> => {
    const [row] = await db()
      .select({ posts: researchSnapshot.posts, fetchedAt: researchSnapshot.fetchedAt, fresh: sql<boolean>`${researchSnapshot.expiresAt} > now()` })
      .from(researchSnapshot)
      .where(where(k))
      .limit(1);
    return row ? { posts: row.posts as SourcePost[], fetchedAt: row.fetchedAt, fresh: row.fresh } : undefined;
  };

  save = async (k: Key, posts: SourcePost[], hours: number) => {
    const expiresAt = new Date(Date.now() + hours * 3_600_000);
    await db()
      .insert(researchSnapshot)
      .values({ ...k, posts, expiresAt })
      .onConflictDoUpdate({ target: [researchSnapshot.platform, researchSnapshot.about, researchSnapshot.query], set: { posts, fetchedAt: new Date(), expiresAt } });
  };

  /** The newest topic research on one platform (TikTok by default) for any of these hashtags, from the last week. */
  latestForHashtags = async (tags: string[], platform = "tiktok") => {
    if (!tags.length) return undefined;
    const [row] = await db()
      .select({ posts: researchSnapshot.posts, fetchedAt: researchSnapshot.fetchedAt })
      .from(researchSnapshot)
      .where(
        and(
          eq(researchSnapshot.platform, platform),
          eq(researchSnapshot.about, "topic"),
          gt(researchSnapshot.fetchedAt, sql`now() - interval '7 days'`),
          // `_` is a LIKE wildcard; tags may contain it.
          or(...tags.map((t) => like(researchSnapshot.query, `%#${t.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`))),
        ),
      )
      .orderBy(desc(researchSnapshot.fetchedAt))
      .limit(1);
    return row ? { posts: row.posts as SourcePost[], fetchedAt: row.fetchedAt } : undefined;
  };
}
