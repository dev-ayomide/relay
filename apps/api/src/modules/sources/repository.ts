import { and, desc, eq, gt } from "drizzle-orm";
import { db } from "@/db/client";
import { artifact } from "@/db/schema";
import type { SourceDoc } from "@relay/shared/schemas";

export class SourceRepository {
  /** The same page read by this project since `after`, so a second ask doesn't read it again. */
  recent = async (projectId: string, url: string, after: Date): Promise<SourceDoc | undefined> => {
    const [row] = await db()
      .select({ body: artifact.body })
      .from(artifact)
      .where(and(eq(artifact.projectId, projectId), eq(artifact.type, "source"), eq(artifact.ref, url), gt(artifact.createdAt, after)))
      .orderBy(desc(artifact.createdAt))
      .limit(1);
    return (row?.body as { source?: SourceDoc } | undefined)?.source;
  };
}
