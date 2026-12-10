import { and, desc, eq, exists, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { project, projectAccount, socialAccount } from "@/db/schema";
import { freshTikTok, type TikTokAccount } from "@/integrations/social/tiktok";
import { decrypt, encrypt } from "@/security/crypto";

export type Platform = "facebook" | "instagram" | "tiktok";

/** Decrypted accounts for one project's run. Never sent to the browser. */
export type LinkedAccounts = {
  facebook?: { pageId: string; name: string; token: string };
  instagram?: { userId: string; username: string; token: string };
  tiktok?: TikTokAccount & { accountId: string };
};

/** What the browser may know about linked accounts: names and handles, never tokens. */
export type PublicAccounts = {
  facebook?: { name: string; id: string };
  instagram?: { username: string; id: string };
  tiktok?: { name: string; id: string };
};

/** A login to store, as the connect flow or the seed script found it. */
export type NewAccount = { platform: Platform; externalId: string; handle: string; token: string; refresh?: string; expiresAt?: Date; scopes?: string };

type Row = typeof socialAccount.$inferSelect;

export const toNewAccount = {
  facebook: (a: NonNullable<LinkedAccounts["facebook"]>): NewAccount => ({ platform: "facebook", externalId: a.pageId, handle: a.name, token: a.token }),
  instagram: (a: NonNullable<LinkedAccounts["instagram"]>): NewAccount => ({ platform: "instagram", externalId: a.userId, handle: a.username, token: a.token }),
  tiktok: (a: TikTokAccount): NewAccount => ({ platform: "tiktok", externalId: a.openId, handle: a.name, token: a.token, refresh: a.refresh, expiresAt: new Date(a.expiresAt) }),
};

function toLinked(rows: Row[]): LinkedAccounts {
  const out: LinkedAccounts = {};
  for (const r of rows) {
    if (r.platform === "facebook") out.facebook = { pageId: r.externalId, name: r.handle, token: decrypt(r.tokenEnc) };
    else if (r.platform === "instagram") out.instagram = { userId: r.externalId, username: r.handle, token: decrypt(r.tokenEnc) };
    else out.tiktok = { accountId: r.id, openId: r.externalId, name: r.handle, token: decrypt(r.tokenEnc), refresh: r.refreshEnc ? decrypt(r.refreshEnc) : "", expiresAt: r.expiresAt?.getTime() ?? 0 };
  }
  return out;
}

function toPublic(rows: Pick<Row, "platform" | "externalId" | "handle">[]): PublicAccounts {
  const out: PublicAccounts = {};
  for (const r of rows) {
    if (r.platform === "instagram") out.instagram = { username: r.handle, id: r.externalId };
    else out[r.platform] = { name: r.handle, id: r.externalId };
  }
  return out;
}

/** Accounts a user may use: ones they linked, and ones linked to a project in their workspace (seeded). */
const usableBy = (userId: string, workspaceId: string) =>
  or(
    eq(socialAccount.ownerId, userId),
    exists(
      db()
        .select({ one: sql`1` })
        .from(projectAccount)
        .innerJoin(project, eq(project.id, projectAccount.projectId))
        .where(and(eq(projectAccount.socialAccountId, socialAccount.id), eq(project.workspaceId, workspaceId))),
    ),
  );

export class SocialRepository {
  /** Insert or update by (platform, external id): every login using the account shares the one row. */
  upsert = async (ownerId: string, a: NewAccount) => {
    const values = { handle: a.handle, tokenEnc: encrypt(a.token), refreshEnc: a.refresh ? encrypt(a.refresh) : null, expiresAt: a.expiresAt ?? null, scopes: a.scopes ?? null, updatedAt: new Date() };
    const [row] = await db()
      .insert(socialAccount)
      .values({ ownerId, platform: a.platform, externalId: a.externalId, ...values })
      .onConflictDoUpdate({ target: [socialAccount.platform, socialAccount.externalId], set: values })
      .returning({ id: socialAccount.id });
    return row.id;
  };

  /** One account per platform per project: linking a new one replaces the old link. */
  link = async (projectId: string, accountId: string, platform: Platform) => {
    await db().transaction(async (tx) => {
      const same = tx.select({ id: socialAccount.id }).from(socialAccount).where(eq(socialAccount.platform, platform));
      await tx.delete(projectAccount).where(and(eq(projectAccount.projectId, projectId), inArray(projectAccount.socialAccountId, same)));
      await tx.insert(projectAccount).values({ projectId, socialAccountId: accountId }).onConflictDoNothing();
    });
  };

  /** The user's most recently updated usable account on a platform, if any (for linking it to a new project). */
  usableOn = async (userId: string, workspaceId: string, platform: Platform) => {
    const [row] = await db()
      .select({ id: socialAccount.id })
      .from(socialAccount)
      .where(and(eq(socialAccount.platform, platform), usableBy(userId, workspaceId)))
      .orderBy(desc(socialAccount.updatedAt))
      .limit(1);
    return row?.id;
  };

  publicFor = async (userId: string, workspaceId: string) => {
    const rows = await db().select({ platform: socialAccount.platform, externalId: socialAccount.externalId, handle: socialAccount.handle }).from(socialAccount).where(usableBy(userId, workspaceId));
    return toPublic(rows);
  };

  /** Platforms linked to each of these projects. */
  platformsByProject = async (projectIds: string[]) => {
    if (!projectIds.length) return new Map<string, Platform[]>();
    const rows = await db()
      .select({ projectId: projectAccount.projectId, platform: socialAccount.platform })
      .from(projectAccount)
      .innerJoin(socialAccount, eq(socialAccount.id, projectAccount.socialAccountId))
      .where(inArray(projectAccount.projectId, projectIds));
    const out = new Map<string, Platform[]>();
    for (const r of rows) out.set(r.projectId, [...(out.get(r.projectId) ?? []), r.platform]);
    return out;
  };

  /** The decrypted accounts linked to one project, for a run. */
  forProject = async (projectId: string) => {
    const rows = await db()
      .select({ account: socialAccount })
      .from(projectAccount)
      .innerJoin(socialAccount, eq(socialAccount.id, projectAccount.socialAccountId))
      .where(eq(projectAccount.projectId, projectId));
    return toLinked(rows.map((r) => r.account));
  };

  /**
   * Unlinks the platform from every project in the workspace. The row itself goes only when it's
   * the user's own and nothing else uses it: seeded accounts are shared with other logins.
   */
  unlink = async (userId: string, workspaceId: string, platform: Platform) => {
    await db().transaction(async (tx) => {
      const mine = tx.select({ id: project.id }).from(project).where(eq(project.workspaceId, workspaceId));
      const onPlatform = tx.select({ id: socialAccount.id }).from(socialAccount).where(eq(socialAccount.platform, platform));
      await tx.delete(projectAccount).where(and(inArray(projectAccount.projectId, mine), inArray(projectAccount.socialAccountId, onPlatform)));
      await tx
        .delete(socialAccount)
        .where(
          and(
            eq(socialAccount.ownerId, userId),
            eq(socialAccount.platform, platform),
            sql`not exists (select 1 from ${projectAccount} where ${projectAccount.socialAccountId} = ${socialAccount.id})`,
          ),
        );
    });
  };

  /**
   * A TikTok login with a working access token. The row is locked while refreshing: TikTok may
   * replace the refresh token, so two refreshes at once would leave one of them holding a dead token.
   */
  freshTikTok = async (accountId: string, signal?: AbortSignal): Promise<TikTokAccount> =>
    db().transaction(async (tx) => {
      const [row] = await tx.select().from(socialAccount).where(eq(socialAccount.id, accountId)).for("update");
      const current = toLinked([row]).tiktok!;
      const { account, refreshed } = await freshTikTok(current, signal);
      if (refreshed) {
        await tx
          .update(socialAccount)
          .set({ tokenEnc: encrypt(account.token), refreshEnc: encrypt(account.refresh), expiresAt: new Date(account.expiresAt), updatedAt: new Date() })
          .where(eq(socialAccount.id, accountId));
      }
      return account;
    });
}
