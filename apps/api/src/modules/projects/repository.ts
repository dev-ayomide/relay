import { keepServerPosts } from "./calendar-merge";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, type Tx } from "@/db/client";
import { project, thread, type StudioState } from "@/db/schema";
import type { CreateProjectBody, UpdateProjectBody } from "./dto";

export type ProjectRow = typeof project.$inferSelect;

export class ProjectRepository {
  list = async (workspaceId: string) => db().select().from(project).where(eq(project.workspaceId, workspaceId)).orderBy(project.createdAt);

  /** A project in this workspace, or undefined: another workspace's id looks exactly like a missing one. */
  /** Any project, for background work that has no signed-in user. */
  byId = async (id: string) => (await db().select().from(project).where(eq(project.id, id)))[0];

  get = async (workspaceId: string, id: string) => {
    const [row] = await db()
      .select()
      .from(project)
      .where(and(eq(project.id, id), eq(project.workspaceId, workspaceId)))
      .limit(1);
    return row;
  };

  /** A project and its first, empty chat. */
  create = async (workspaceId: string, p: Omit<CreateProjectBody, "connected">, studio: StudioState = {}, tx?: Tx) => {
    const run = async (t: Tx) => {
      const [row] = await t
        .insert(project)
        .values({ workspaceId, name: p.name, url: p.url, tagline: p.tagline ?? p.profile?.tagline ?? "", color: p.color, profile: p.profile, goals: p.goals, studio })
        .returning();
      return row;
    };
    return tx ? run(tx) : db().transaction(run);
  };

  update = async (workspaceId: string, id: string, patch: UpdateProjectBody) => {
    const { studio, ...fields } = patch;
    return db().transaction(async (tx) => {
      const [current] = await tx
        .select({ studio: project.studio })
        .from(project)
        .where(and(eq(project.id, id), eq(project.workspaceId, workspaceId)))
        .for("update");
      if (!current) return undefined;
      const [row] = await tx
        .update(project)
        .set({ ...fields, ...(studio ? { studio: { ...current.studio, ...studio, ...(studio.calendar ? { calendar: keepServerPosts(current.studio.calendar, studio.calendar) } : {}) } } : {}), updatedAt: new Date() })
        .where(eq(project.id, id))
        .returning();
      return row;
    });
  };

  /** Merge a change into the Studio state under a row lock (tools and the user both write it). */
  updateStudio = async (id: string, fn: (s: StudioState) => StudioState) =>
    db().transaction(async (tx) => {
      const [current] = await tx.select({ studio: project.studio }).from(project).where(eq(project.id, id)).for("update");
      if (!current) return;
      await tx.update(project).set({ studio: fn(current.studio), updatedAt: new Date() }).where(eq(project.id, id));
    });

  setProfile = async (id: string, profile: NonNullable<ProjectRow["profile"]>) => {
    await db().update(project).set({ profile, tagline: profile.tagline, updatedAt: new Date() }).where(eq(project.id, id));
  };

  remove = async (workspaceId: string, id: string) => {
    const rows = await db()
      .delete(project)
      .where(and(eq(project.id, id), eq(project.workspaceId, workspaceId)))
      .returning({ id: project.id });
    return rows.length > 0;
  };

  threadsOf = async (projectIds: string[]) => {
    if (!projectIds.length) return [];
    return db().select().from(thread).where(inArray(thread.projectId, projectIds)).orderBy(desc(thread.updatedAt));
  };
}
