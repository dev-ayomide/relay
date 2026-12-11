import { and, eq, gt, lt } from "drizzle-orm";
import { db } from "@/db/client";
import { appUser, session, workspace } from "@/db/schema";

export class AuthRepository {
  userByName = async (username: string) => {
    const [row] = await db().select().from(appUser).where(eq(appUser.username, username)).limit(1);
    return row;
  };

  createSession = async (userId: string, tokenHash: string, expiresAt: Date) => {
    await db().transaction(async (tx) => {
      // Tidy this user's expired sessions while we're here.
      await tx.delete(session).where(and(eq(session.userId, userId), lt(session.expiresAt, new Date())));
      await tx.insert(session).values({ userId, tokenHash, expiresAt });
    });
  };

  deleteSession = async (tokenHash: string) => {
    await db().delete(session).where(eq(session.tokenHash, tokenHash));
  };

  /** The signed-in user and their workspace, if the session exists and hasn't expired. */
  bySession = async (tokenHash: string) => {
    const [row] = await db()
      .select({ id: appUser.id, username: appUser.username, role: appUser.role, workspaceId: workspace.id, timezone: workspace.timezone })
      .from(session)
      .innerJoin(appUser, eq(appUser.id, session.userId))
      .innerJoin(workspace, eq(workspace.userId, appUser.id))
      .where(and(eq(session.tokenHash, tokenHash), gt(session.expiresAt, new Date())))
      .limit(1);
    return row;
  };

  setTimezone = async (workspaceId: string, timezone: string) => {
    await db().update(workspace).set({ timezone }).where(eq(workspace.id, workspaceId));
  };
}
