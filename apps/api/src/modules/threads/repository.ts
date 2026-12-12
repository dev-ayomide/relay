import { and, asc, eq, sql } from "drizzle-orm";
import type { RelayUIMessage } from "@relay/shared/ui";
import { db, type Tx } from "@/db/client";
import { message, project, thread } from "@/db/schema";

export type ThreadRow = typeof thread.$inferSelect;

export class ThreadRepository {
  /** A thread whose project is in this workspace, with that project; undefined otherwise. */
  get = async (workspaceId: string, id: string) => {
    const [row] = await db()
      .select({ thread, project })
      .from(thread)
      .innerJoin(project, eq(project.id, thread.projectId))
      .where(and(eq(thread.id, id), eq(project.workspaceId, workspaceId)))
      .limit(1);
    return row;
  };

  create = async (projectId: string, opts: { title?: string; startedBy?: "user" | "agent" } = {}, tx?: Tx) => {
    const [row] = await (tx ?? db())
      .insert(thread)
      .values({ projectId, title: opts.title ?? "New chat", startedBy: opts.startedBy ?? "user" })
      .returning();
    return row;
  };

  messages = async (threadId: string): Promise<RelayUIMessage[]> => {
    const rows = await db().select().from(message).where(eq(message.threadId, threadId)).orderBy(asc(message.createdAt), asc(message.id));
    return rows.map((r) => ({ id: r.id, role: r.role, parts: r.parts }) as RelayUIMessage);
  };

  /** Insert or update one message. An id that belongs to another thread is never overwritten. */
  saveMessage = async (threadId: string, m: RelayUIMessage, tx?: Tx) => {
    await (tx ?? db())
      .insert(message)
      .values({ id: m.id, threadId, role: m.role, parts: m.parts })
      .onConflictDoUpdate({ target: message.id, set: { parts: m.parts, updatedAt: new Date() }, setWhere: sql`${message.threadId} = excluded.thread_id` });
  };

  /** A thread of this project, or undefined (it may have been deleted). */
  inProject = async (projectId: string, id: string) => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    const [row] = await db().select().from(thread).where(and(eq(thread.id, id), eq(thread.projectId, projectId)));
    return row;
  };

  removeMessage = async (threadId: string, id: string) => {
    await db().delete(message).where(and(eq(message.threadId, threadId), eq(message.id, id)));
  };

  touch = async (id: string, patch: Partial<Pick<ThreadRow, "title" | "lastReadAt">> = {}) => {
    await db()
      .update(thread)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(thread.id, id));
  };

  markRead = async (id: string) => {
    await db().update(thread).set({ lastReadAt: new Date() }).where(eq(thread.id, id));
  };

  rename = async (id: string, title: string) => {
    await db().update(thread).set({ title }).where(eq(thread.id, id));
  };

  remove = async (id: string) => {
    await db().delete(thread).where(eq(thread.id, id));
  };
}
