import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

process.env.SESSION_SECRET ??= "test-secret-test-secret-test-secret-123";

/** The daily Housekeeping job against a real Postgres, with fake TikTok and Meta. */
describe.skipIf(!process.env.DATABASE_URL)("housekeeping", async () => {
  const { db, closeDb } = await import("@/db/client");
  const schema = await import("@/db/schema");
  const { eq, inArray } = await import("drizzle-orm");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { AppError } = await import("@/http/errors");
  const { encrypt } = await import("@/security/crypto");
  const { JobRunner } = await import("./runner");
  const { Housekeeping } = await import("./housekeeping");

  const tag = randomBytes(4).toString("hex");
  const now = new Date("2026-12-14T03:00:00Z");
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);
  const raised: { projectId: string; keys: string[] }[] = [];
  const wake = { raise: async (projectId: string, r: { key: string }[]) => (raised.push({ projectId, keys: r.map((x) => x.key) }), []) };
  const refreshedIds: string[] = [];
  let userId: string;
  let projectId: string;
  const accounts: Record<string, string> = {};

  const keeper = new Housekeeping(
    new JobRunner(() => now),
    wake as never,
    {
      freshTikTok: async (id) => {
        if (id === accounts.revoked) throw new AppError("upstream", "TikTok couldn't refresh the login: invalid_grant.", { retryable: false });
        if (id === accounts.slow) throw new AppError("upstream", "TikTok timed out.", { retryable: true });
        refreshedIds.push(id);
      },
      metaTokenInfo: async (token) => (token === "ig-token" ? { valid: true, expiresAt: new Date("2027-02-10T00:00:00Z") } : { valid: false, expiresAt: null }),
    },
    () => now,
  );

  beforeAll(async () => {
    await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../../../drizzle", import.meta.url)) });
    const [u] = await db().insert(schema.appUser).values({ username: `keep-${tag}`, passwordHash: "x" }).returning();
    userId = u.id;
    const [w] = await db().insert(schema.workspace).values({ userId: u.id }).returning();
    const [p] = await db().insert(schema.project).values({ workspaceId: w.id, name: "Tempo" }).returning();
    projectId = p.id;
    const add = async (name: string, platform: "tiktok" | "instagram" | "facebook", o: { token?: string; refresh?: string; expiresAt?: Date } = {}) => {
      const [a] = await db()
        .insert(schema.socialAccount)
        .values({ ownerId: u.id, platform, externalId: `${tag}-${name}`, handle: name, tokenEnc: encrypt(o.token ?? "t"), refreshEnc: o.refresh ? encrypt(o.refresh) : null, expiresAt: o.expiresAt ?? null })
        .returning();
      accounts[name] = a.id;
      await db().insert(schema.projectAccount).values({ projectId: p.id, socialAccountId: a.id }).onConflictDoNothing();
    };
    await add("stale", "tiktok", { refresh: "r", expiresAt: daysAgo(3) });
    await add("fresh", "tiktok", { refresh: "r", expiresAt: new Date(now.getTime() + 3_600_000) });
    await add("revoked", "tiktok", { refresh: "r", expiresAt: daysAgo(1) });
    await add("slow", "tiktok", { refresh: "r", expiresAt: daysAgo(1) });
    await add("insta", "instagram", { token: "ig-token" });
    await add("page", "facebook", { token: "dead-page-token" });
  });

  afterAll(async () => {
    await db().delete(schema.job).where(eq(schema.job.kind, "housekeeping"));
    await db().delete(schema.socialAccount).where(inArray(schema.socialAccount.id, Object.values(accounts)));
    await db().delete(schema.appUser).where(eq(schema.appUser.username, `keep-${tag}`));
    await closeDb();
  });

  it("refreshes TikTok logins that ran out, reads Meta expiry, and reports the ones that stopped working", async () => {
    expect(await keeper.logins()).toMatchObject({ refreshed: 1, broken: 2 });
    expect(refreshedIds).toEqual([accounts.stale]);
    const [ig] = await db().select().from(schema.socialAccount).where(eq(schema.socialAccount.id, accounts.insta));
    expect(ig.expiresAt?.toISOString()).toBe("2027-02-10T00:00:00.000Z");
    // The revoked TikTok and the dead Page token; a timeout is just tried again tomorrow.
    const keys = raised.filter((r) => r.projectId === projectId).flatMap((r) => r.keys);
    expect(keys.sort()).toEqual(["login_broken:facebook:page", "login_broken:tiktok:revoked"]);
  });

  it("clears expired sessions, old research, finished jobs and old signals, but keeps what's still in use", async () => {
    await db().insert(schema.session).values([
      { tokenHash: `${tag}-old`, userId, expiresAt: daysAgo(1) },
      { tokenHash: `${tag}-live`, userId, expiresAt: new Date(now.getTime() + 86_400_000) },
    ]);
    await db().insert(schema.researchSnapshot).values([
      { platform: "tiktok", about: `x-${tag}`, query: "old", posts: [], expiresAt: daysAgo(40) },
      { platform: "tiktok", about: `x-${tag}`, query: "recent", posts: [], expiresAt: daysAgo(2) },
    ]);
    await db().insert(schema.job).values([
      { kind: "housekeeping", runAt: daysAgo(40), status: "done", finishedAt: daysAgo(40), uniqueKey: `${tag}-a` },
      { kind: "housekeeping", runAt: daysAgo(40), status: "queued", uniqueKey: `${tag}-b` },
    ]);
    const base = { projectId, kind: "empty_days", importance: 1, urgency: 1, certainty: 1, summary: "s" };
    const [gone, used, live] = await db()
      .insert(schema.signal)
      .values([
        { ...base, key: `${tag}-1`, expiresAt: daysAgo(35) },
        { ...base, key: `${tag}-2`, expiresAt: daysAgo(35) },
        { ...base, key: `${tag}-3`, expiresAt: daysAgo(1) },
      ])
      .returning();
    await db().insert(schema.suggestion).values({ projectId, signalId: used.id, kind: "empty_days", status: "dismissed" });

    await keeper.clear();
    const hashes = (await db().select().from(schema.session).where(eq(schema.session.userId, userId))).map((s) => s.tokenHash);
    expect(hashes).toEqual([`${tag}-live`]);
    expect((await db().select().from(schema.researchSnapshot).where(eq(schema.researchSnapshot.about, `x-${tag}`))).map((r) => r.query)).toEqual(["recent"]);
    expect((await db().select().from(schema.job).where(inArray(schema.job.uniqueKey, [`${tag}-a`, `${tag}-b`]))).map((j) => j.uniqueKey)).toEqual([`${tag}-b`]);
    const left = (await db().select().from(schema.signal).where(inArray(schema.signal.id, [gone.id, used.id, live.id]))).map((s) => s.id);
    expect(left.sort()).toEqual([used.id, live.id].sort());
  });

  it("queues one run a day at 3:00 UTC", async () => {
    expect((await keeper.queueNext()).toISOString()).toBe("2026-12-15T03:00:00.000Z");
    await keeper.queueNext();
    const rows = await db().select().from(schema.job).where(eq(schema.job.uniqueKey, "housekeeping:2026-12-15"));
    expect(rows).toHaveLength(1);
  });

  it("queues the day after its own slot, even when it runs early", async () => {
    const [j] = await db().select().from(schema.job).where(eq(schema.job.uniqueKey, "housekeeping:2026-12-15"));
    await keeper.run(j);
    expect(await db().select().from(schema.job).where(eq(schema.job.uniqueKey, "housekeeping:2026-12-16"))).toHaveLength(1);
  });
});
