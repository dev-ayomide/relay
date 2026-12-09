import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { artifact } from "@/db/schema";
import type { Brief } from "@relay/shared/schemas";
import type { DraftOutput } from "@relay/shared/ui";

/** Saved work whose words count as "already posted or drafted" for the repeat check. */
const WRITTEN = ["copy", "draft", "post"];

export class ContentRepository {
  /** A brief by the id write_brief returned (kept as the artifact's ref). */
  brief = async (projectId: string, ref: string): Promise<Brief | undefined> => {
    const [row] = await db()
      .select({ body: artifact.body })
      .from(artifact)
      .where(and(eq(artifact.projectId, projectId), eq(artifact.type, "brief"), eq(artifact.ref, ref)))
      .orderBy(desc(artifact.createdAt))
      .limit(1);
    return (row?.body as { brief?: Brief } | undefined)?.brief;
  };

  /** Drafts by the id draft_content returned (kept as the artifact's ref). */
  draft = async (projectId: string, ref: string): Promise<DraftOutput | undefined> => {
    const [row] = await db()
      .select({ body: artifact.body })
      .from(artifact)
      .where(and(eq(artifact.projectId, projectId), eq(artifact.type, "draft"), eq(artifact.ref, ref)))
      .orderBy(desc(artifact.createdAt))
      .limit(1);
    return row?.body as DraftOutput | undefined;
  };

  /** The words of the last 30 pieces of copy, drafts and posts, newest first. */
  recentWords = async (projectId: string, limit = 30, types = WRITTEN): Promise<string[]> => {
    const rows = await db()
      .select({ type: artifact.type, body: artifact.body })
      .from(artifact)
      .where(and(eq(artifact.projectId, projectId), inArray(artifact.type, types)))
      .orderBy(desc(artifact.createdAt))
      .limit(limit);
    return rows.flatMap(({ type, body }) => textsOf(type, body)).slice(0, limit * 3);
  };
}

export function textsOf(type: string, body: unknown): string[] {
  const b = (body ?? {}) as { items?: unknown; caption?: unknown; angles?: { hook?: string; caption?: string }[]; chosen?: number };
  if (type === "copy" && Array.isArray(b.items)) return b.items.filter((x): x is string => typeof x === "string");
  if (type === "post" && typeof b.caption === "string") return [b.caption];
  if (type === "draft" && Array.isArray(b.angles)) {
    const pick = b.angles[b.chosen ?? 0];
    return pick ? [pick.hook, pick.caption].filter((x): x is string => typeof x === "string" && !!x) : [];
  }
  return [];
}
