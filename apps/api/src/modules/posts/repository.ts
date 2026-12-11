import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { post, project } from "@/db/schema";

export type PostRow = typeof post.$inferSelect;
export type NewPost = typeof post.$inferInsert;

export class PostRepository {
  create = async (p: NewPost) => {
    const [row] = await db().insert(post).values(p).returning();
    return row;
  };

  get = async (id: string) => (await db().select().from(post).where(eq(post.id, id)))[0];

  /** A post in one of this workspace's projects. */
  inWorkspace = async (workspaceId: string, id: string) => {
    const [row] = await db()
      .select({ post })
      .from(post)
      .innerJoin(project, eq(project.id, post.projectId))
      .where(and(eq(post.id, id), eq(project.workspaceId, workspaceId)));
    return row?.post;
  };

  update = async (id: string, fields: Partial<PostRow>) => {
    const [row] = await db().update(post).set(fields).where(eq(post.id, id)).returning();
    return row;
  };

  /** Moves a post from one status to another only if it's still in the first, so two callers can't both act on it. */
  move = async (id: string, from: PostRow["status"], fields: Partial<PostRow>) => {
    const [row] = await db()
      .update(post)
      .set(fields)
      .where(and(eq(post.id, id), eq(post.status, from)))
      .returning();
    return row;
  };
}
