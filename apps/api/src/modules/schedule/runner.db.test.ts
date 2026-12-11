import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/** The job runner against a real Postgres. Skipped without a database. */
const hasDb = !!process.env.DATABASE_URL;

describe.skipIf(!hasDb)("job runner", async () => {
  const { db, closeDb } = await import("@/db/client");
  const schema = await import("@/db/schema");
  const { eq, like } = await import("drizzle-orm");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { JobRunner, Later, DAILY_BACKGROUND_RUNS } = await import("./runner");

  const tag = randomBytes(4).toString("hex");
  const kind = (k: string) => `test-${tag}-${k}`;
  let workspaceId: string;
  let projectId: string;
  const runners: InstanceType<typeof JobRunner>[] = [];
  const fresh = () => {
    const r = new JobRunner();
    runners.push(r);
    return r;
  };
  const row = async (id: string) => (await db().select().from(schema.job).where(eq(schema.job.id, id)))[0];

  beforeAll(async () => {
    await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../../../drizzle", import.meta.url)) });
    const [u] = await db().insert(schema.appUser).values({ username: `jobs-${tag}`, passwordHash: "x" }).returning();
    const [w] = await db().insert(schema.workspace).values({ userId: u.id }).returning();
    const [p] = await db().insert(schema.project).values({ workspaceId: w.id, name: "Tempo" }).returning();
    workspaceId = w.id;
    projectId = p.id;
  });

  beforeEach(async () => {
    for (const r of runners.splice(0)) await r.stop(1_000);
  });

  afterAll(async () => {
    for (const r of runners) await r.stop(1_000);
    await db().delete(schema.job).where(like(schema.job.kind, `test-${tag}-%`));
    await db().delete(schema.appUser).where(eq(schema.appUser.username, `jobs-${tag}`));
    await closeDb();
  });

  it("runs a due job once and marks it done", async () => {
    const seen: string[] = [];
    const r = fresh().register(kind("once"), { run: async (j) => void seen.push(j.id) });
    const j = await r.enqueue({ kind: kind("once"), runAt: new Date(), projectId });
    r.start();
    await r.tick();
    await r.idle();
    expect(seen).toEqual([j!.id]);
    expect((await row(j!.id)).status).toBe("done");
  });

  it("drops a second job with the same key while the first is waiting, and allows it once finished", async () => {
    const r = fresh().register(kind("key"), { run: async () => {} });
    const key = `${kind("key")}:post-1`;
    const later = new Date(Date.now() + 3_600_000);
    const a = await r.enqueue({ kind: kind("key"), runAt: later, uniqueKey: key });
    const b = await r.enqueue({ kind: kind("key"), runAt: later, uniqueKey: key });
    expect(a).toBeTruthy();
    expect(b).toBeUndefined();
    expect(await r.cancel(key)).toBe(true);
    const c = await r.enqueue({ kind: kind("key"), runAt: later, uniqueKey: key });
    expect(c).toBeTruthy();
  });

  it("lets only one of two runners claim a job", async () => {
    let n = 0;
    const handler = { run: async () => void n++ };
    const r1 = fresh().register(kind("race"), handler);
    const r2 = fresh().register(kind("race"), handler);
    await r1.enqueue({ kind: kind("race"), runAt: new Date() });
    r1.start();
    r2.start();
    await Promise.all([r1.tick(), r2.tick()]);
    await Promise.all([r1.idle(), r2.idle()]);
    expect(n).toBe(1);
  });

  it("retries a failure later, then gives up and tells the handler", async () => {
    let now = new Date();
    const failed: string[] = [];
    const r = fresh();
    Object.assign(r, { now: () => now });
    r.register(kind("fail"), { run: async () => Promise.reject(new Error("TikTok timed out")), failed: async (_j, e) => void failed.push(e) });
    const j = await r.enqueue({ kind: kind("fail"), runAt: now, maxAttempts: 2 });
    r.start();
    await r.tick();
    await r.idle();
    let x = await row(j!.id);
    expect(x.status).toBe("queued");
    expect(x.attempts).toBe(1);
    expect(x.lastError).toBe("TikTok timed out");
    expect(new Date(x.runAt).getTime()).toBeGreaterThan(now.getTime());

    now = new Date(new Date(x.runAt).getTime() + 1);
    await r.tick();
    await r.idle();
    x = await row(j!.id);
    expect(x.status).toBe("failed");
    expect(failed).toEqual(["TikTok timed out"]);
  });

  it("takes over a job whose runner stopped mid-way once its lease has passed", async () => {
    const r = fresh().register(kind("lease"), { run: async () => {} });
    const [j] = await db()
      .insert(schema.job)
      .values({ kind: kind("lease"), runAt: new Date(Date.now() - 60_000), status: "running", attempts: 1, lockedUntil: new Date(Date.now() - 1_000) })
      .returning();
    r.start();
    await r.tick();
    await r.idle();
    const x = await row(j.id);
    expect(x.status).toBe("done");
    expect(x.attempts).toBe(2);
  });

  it("leaves a job alone while another runner's lease is current", async () => {
    let ran = false;
    const r = fresh().register(kind("held"), { run: async () => void (ran = true) });
    await db()
      .insert(schema.job)
      .values({ kind: kind("held"), runAt: new Date(Date.now() - 60_000), status: "running", attempts: 1, lockedUntil: new Date(Date.now() + 60_000) });
    r.start();
    await r.tick();
    await r.idle();
    expect(ran).toBe(false);
  });

  it("postpones a model job to tomorrow once the workspace's daily budget is used, without using an attempt", async () => {
    await db()
      .insert(schema.run)
      .values(Array.from({ length: DAILY_BACKGROUND_RUNS }, () => ({ projectId, trigger: "schedule" as const, status: "done" as const })));
    let ran = false;
    const r = fresh().register(kind("budget"), { usesModel: true, run: async () => void (ran = true) });
    const j = await r.enqueue({ kind: kind("budget"), runAt: new Date(), workspaceId, projectId });
    r.start();
    await r.tick();
    await r.idle();
    const x = await row(j!.id);
    expect(ran).toBe(false);
    expect(x.status).toBe("queued");
    expect(x.attempts).toBe(0);
    expect(new Date(x.runAt).getUTCHours()).toBe(0);
    expect(new Date(x.runAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("lets a handler ask to run again later", async () => {
    const r = fresh().register(kind("later"), { run: async () => Promise.reject(new Later(new Date(Date.now() + 60_000), "Waiting for the video")) });
    const j = await r.enqueue({ kind: kind("later"), runAt: new Date() });
    r.start();
    await r.tick();
    await r.idle();
    const x = await row(j!.id);
    expect(x.status).toBe("queued");
    expect(x.lastError).toBe("Waiting for the video");
  });
});
