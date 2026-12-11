import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** Measuring, signals and the judge against a real Postgres. Nothing calls a platform or a model. */
const hasDb = !!process.env.DATABASE_URL;

const account = vi.hoisted(() => ({ posts: [] as { id: string; caption: string; at?: string; views?: number; likes: number; comments: number; shares: number }[] }));
vi.mock("@/modules/agent/tools/performance", () => ({
  readLinked: async (platform: string) => ({ platform, handle: "tempo", source: "linked", posts: account.posts }),
}));

describe("nextLocalHour", async () => {
  const { nextLocalHour } = await import("./service");
  it("finds 9:00 in the owner's time zone, including half-hour zones", () => {
    const after = new Date("2026-12-11T21:00:00Z");
    expect(nextLocalHour(after, "Africa/Lagos", 9).toISOString()).toBe("2026-12-12T08:00:00.000Z");
    expect(nextLocalHour(after, "Asia/Kolkata", 9).toISOString()).toBe("2026-12-12T03:30:00.000Z");
    expect(nextLocalHour(after, "not/a-zone", 9).toISOString()).toBe("2026-12-12T09:00:00.000Z");
  });
});

describe.skipIf(!hasDb)("waking up", async () => {
  const { db, closeDb } = await import("@/db/client");
  const schema = await import("@/db/schema");
  const { and, eq } = await import("drizzle-orm");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { JobRunner } = await import("@/modules/schedule/runner");
  const { WakeService } = await import("./service");
  const { PostRepository } = await import("@/modules/posts/repository");
  const { SocialRepository } = await import("@/modules/connect/repository");

  const tag = randomBytes(4).toString("hex");
  let now = new Date("2026-12-11T10:00:00Z");
  const runner = new JobRunner(() => now);
  const social = new SocialRepository();
  Object.assign(social, { forProject: async () => ({ instagram: { userId: "u", token: "t", username: "tempo" } }) });
  const wake = new WakeService(runner, new PostRepository(), social, () => now);
  let workspaceId: string;
  const projects: string[] = [];

  const newProject = async (studio = {}) => {
    const [p] = await db().insert(schema.project).values({ workspaceId, name: `Tempo ${projects.length}`, studio }).returning();
    projects.push(p.id);
    return p.id;
  };
  const strong = (key: string, importance = 0.9) => ({ kind: "test", key: `${tag}:${key}`, importance, urgency: 1, certainty: 1, summary: key });
  const statusOf = async (projectId: string) => Object.fromEntries((await db().select().from(schema.signal).where(eq(schema.signal.projectId, projectId))).map((s) => [s.summary, s.status]));

  beforeAll(async () => {
    await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../../../drizzle", import.meta.url)) });
    const [u] = await db().insert(schema.appUser).values({ username: `wake-${tag}`, passwordHash: "x" }).returning();
    const [w] = await db().insert(schema.workspace).values({ userId: u.id, timezone: "Africa/Lagos" }).returning();
    workspaceId = w.id;
  });

  afterAll(async () => {
    for (const id of projects) await db().delete(schema.job).where(eq(schema.job.projectId, id));
    await db().delete(schema.appUser).where(eq(schema.appUser.username, `wake-${tag}`));
    await closeDb();
  });

  it("sends three suggestions a day across the workspace, holds the fourth, and sends it tomorrow", async () => {
    const a = await newProject();
    const b = await newProject();
    await wake.raise(a, [strong("a1", 0.95), strong("a2", 0.9)]);
    await wake.raise(b, [strong("b1", 0.8), strong("b2", 0.7)]);
    expect(await statusOf(a)).toEqual({ a1: "suggested", a2: "suggested" });
    expect(await statusOf(b)).toEqual({ b1: "suggested", b2: "held" });
    const queued = await db().select().from(schema.job).where(and(eq(schema.job.projectId, b), eq(schema.job.kind, "suggest")));
    expect(queued).toHaveLength(1);

    now = new Date("2026-12-12T09:00:00Z");
    await wake.judgeProject(b);
    expect(await statusOf(b)).toEqual({ b1: "suggested", b2: "suggested" });
  });

  it("drops a repeat and anything under 0.40", async () => {
    now = new Date("2026-12-14T09:00:00Z");
    const p = await newProject();
    await wake.raise(p, [strong("same"), strong("weak", 0.3)]);
    await wake.raise(p, [{ ...strong("same"), summary: "same again" }]);
    expect(await statusOf(p)).toEqual({ same: "suggested", weak: "dropped", "same again": "dropped" });
  });

  it("measures a post, saves the numbers and raises it when it's at twice normal", async () => {
    now = new Date("2026-12-15T09:00:00Z");
    const p = await newProject();
    const [post] = await db()
      .insert(schema.post)
      .values({ projectId: p, platform: "instagram", caption: "Plan your week in 10 minutes", scheduledFor: now, status: "published", externalId: "ig-5", postedAt: now })
      .returning();
    account.posts = [
      ...[100, 120, 90, 110, 105].map((v, i) => ({ id: `old-${i}`, caption: "old", views: v, likes: 1, comments: 0, shares: 0 })),
      { id: "ig-5", caption: "Plan your week in 10 minutes", views: 315, likes: 40, comments: 5, shares: 2 },
    ];
    await wake.queueMeasures(post.id, p, now);
    const jobs = await db().select().from(schema.job).where(eq(schema.job.projectId, p));
    expect(jobs.map((j) => j.uniqueKey).sort()).toEqual([`measure:${post.id}:2`, `measure:${post.id}:24`, `measure:${post.id}:72`].sort());

    await wake.measure({ ...jobs.find((j) => j.uniqueKey?.endsWith(":24"))! }, new AbortController().signal);
    const [snap] = await db().select().from(schema.metricSnapshot).where(eq(schema.metricSnapshot.postId, post.id));
    expect(snap).toMatchObject({ hours: 24, views: 315, likes: 40, vsNormal: 3 });
    const [sig] = await db().select().from(schema.signal).where(eq(schema.signal.projectId, p));
    expect(sig).toMatchObject({ kind: "post_above_normal", status: "suggested" });
    expect(sig.summary).toBe("Your Instagram post “Plan your week in 10 minutes” has 3× your usual views after 24 hours (315 vs 105).");
  });

  it("scans: empty days and a saved date, then queues tomorrow's scan", async () => {
    now = new Date("2026-12-16T08:00:00Z");
    const item = (id: string, day: string) => ({ id, day, time: "9:00", platform: "tiktok", format: "Reel", title: id, status: "draft" });
    const p = await newProject({ calendar: [item("a", "Mon"), item("b", "Tue"), item("c", "Wed")] });
    await db().insert(schema.memory).values({ projectId: p, kind: "fact", text: "Tempo 2.0 launches on 20 Dec", source: "user" });
    await wake.scan({ projectId: p } as never, new AbortController().signal);
    const sigs = await db().select().from(schema.signal).where(eq(schema.signal.projectId, p));
    expect(sigs.map((s) => s.kind).sort()).toEqual(["empty_days", "saved_date"]);
    expect(sigs.find((s) => s.kind === "saved_date")?.summary).toBe("“Tempo 2.0 launches on 20 Dec” is in 4 days.");
    const [next] = await db().select().from(schema.job).where(and(eq(schema.job.projectId, p), eq(schema.job.kind, "scan")));
    expect(next.runAt.toISOString()).toBe("2026-12-17T08:00:00.000Z");
  });

  it("watches the @handles the user saved as competitors", async () => {
    const p = await newProject();
    await db()
      .insert(schema.memory)
      .values([
        { projectId: p, kind: "entity", text: "Competitor: @rivalapp on TikTok", source: "user" },
        { projectId: p, kind: "entity", text: "Email me at a@b.co, also watch @focusly.", source: "user" },
        { projectId: p, kind: "fact", text: "Our own handle is @tempo", source: "user" },
      ]);
    expect((await wake.syncWatches(p)).sort()).toEqual(["focusly", "rivalapp"]);
    await wake.syncWatches(p);
    expect(await db().select().from(schema.watch).where(eq(schema.watch.projectId, p))).toHaveLength(2);
  });

  it("marks an example signal as an example", async () => {
    now = new Date("2026-12-20T09:00:00Z");
    const p = await newProject();
    const [id] = await wake.example(p);
    const [s] = await db().select().from(schema.suggestion).where(eq(schema.suggestion.id, id));
    expect(s).toMatchObject({ kind: "example", example: 1 });
  });
});
