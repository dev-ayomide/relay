import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Posting at an approved time, against a real Postgres, with a fake platform: nothing is ever
 * really posted. Skipped without a database.
 */
const hasDb = !!process.env.DATABASE_URL;

const platform = vi.hoisted(() => ({
  sent: [] as string[],
  /** What the next send does. */
  next: "ok" as "ok" | "retryable" | "refused" | "maybe",
  /** What a "did it go out?" check finds. */
  found: undefined as { id: string; url?: string } | null | undefined,
}));

vi.mock("./send", async (orig) => {
  const real = await orig<typeof import("./send")>();
  const { AppError } = await import("@/http/errors");
  return {
    ...real,
    sendPost: async (input: { caption: string }) => {
      if (platform.next === "retryable") throw new AppError("upstream", "Meta is busy.", { retryable: true });
      if (platform.next === "refused") throw new AppError("not_configured", "No Instagram account is linked.");
      if (platform.next === "maybe") throw new real.MaybePosted(new Error("Instagram timed out."));
      platform.sent.push(input.caption);
      return { id: "ig-1", status: "published", url: "https://instagram.com/p/1" };
    },
    whetherPosted: async () => platform.found,
  };
});

describe.skipIf(!hasDb)("scheduled posts", async () => {
  const { db, closeDb } = await import("@/db/client");
  const schema = await import("@/db/schema");
  const { eq, like } = await import("drizzle-orm");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { JobRunner } = await import("@/modules/schedule/runner");
  const { PostService } = await import("./service");
  const { PostRepository } = await import("./repository");
  const { ProjectRepository } = await import("@/modules/projects/repository");
  const { SocialRepository } = await import("@/modules/connect/repository");
  const { ThreadRepository } = await import("@/modules/threads/repository");

  const tag = randomBytes(4).toString("hex");
  let me: { user: { id: string; username: string; role: "owner" }; workspace: { id: string; timezone: string } };
  let projectId: string;
  let threadId: string;
  let now = new Date();
  const runner = new JobRunner(() => now);
  const social = new SocialRepository();
  Object.assign(social, { forProject: async () => ({ instagram: { userId: "u", token: "t", username: "tempo" } }) });
  let allowed = new Set(["instagram"]);
  const posts = new PostService(new PostRepository(), new ProjectRepository(), social, runner, () => now, () => allowed);
  runner.register("publish", { run: posts.run, failed: posts.failed });

  const calendar = async () => (await db().select({ studio: schema.project.studio }).from(schema.project).where(eq(schema.project.id, projectId)))[0].studio.calendar ?? [];
  const postRow = async (id: string) => (await db().select().from(schema.post).where(eq(schema.post.id, id)))[0];
  const inThread = async () => (await new ThreadRepository().messages(threadId)).map((m) => (m.parts[0] as { text?: string }).text ?? "");
  /** Moves the clock to the post's time and runs what's due. */
  const at = async (d: Date) => {
    now = new Date(d.getTime() + 1);
    await runner.tick();
    await runner.idle();
  };
  const schedule = (caption: string, minutes = 30) =>
    posts.schedule({ projectId, threadId, platform: "instagram", caption, at: new Date(now.getTime() + minutes * 60_000), timezone: "Africa/Lagos" });

  beforeAll(async () => {
    await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../../../drizzle", import.meta.url)) });
    const [u] = await db().insert(schema.appUser).values({ username: `posts-${tag}`, passwordHash: "x" }).returning();
    const [w] = await db().insert(schema.workspace).values({ userId: u.id }).returning();
    const [p] = await db().insert(schema.project).values({ workspaceId: w.id, name: "Tempo" }).returning();
    const [t] = await db().insert(schema.thread).values({ projectId: p.id }).returning();
    me = { user: { id: u.id, username: u.username, role: "owner" }, workspace: { id: w.id, timezone: "Africa/Lagos" } };
    projectId = p.id;
    threadId = t.id;
    runner.start();
  });

  beforeEach(() => {
    platform.sent = [];
    platform.next = "ok";
    platform.found = undefined;
    allowed = new Set(["instagram"]);
    now = new Date();
  });

  afterAll(async () => {
    await runner.stop(1_000);
    await db().delete(schema.job).where(like(schema.job.uniqueKey, "publish:%")).catch(() => {});
    await db().delete(schema.appUser).where(eq(schema.appUser.username, `posts-${tag}`));
    await closeDb();
  });

  it("puts an approved post on the calendar and posts it once at its time", async () => {
    const p = await schedule("Plan your week in 10 minutes");
    const item = (await calendar()).find((x) => x.id === p.planItemId)!;
    expect(item).toMatchObject({ status: "scheduled", post: { id: p.id, status: "scheduled" } });

    await at(new Date(now.getTime() + 5 * 60_000));
    expect(platform.sent).toEqual([]);

    await at(p.scheduledFor);
    expect(platform.sent).toEqual(["Plan your week in 10 minutes"]);
    expect(await postRow(p.id)).toMatchObject({ status: "published", externalId: "ig-1" });
    expect((await calendar()).find((x) => x.id === p.planItemId)).toMatchObject({ status: "posted", post: { status: "published", url: "https://instagram.com/p/1" } });

    await at(new Date(p.scheduledFor.getTime() + 60 * 60_000));
    expect(platform.sent).toHaveLength(1);
  });

  it("refuses a time that has passed", async () => {
    await expect(schedule("Too late", -5)).rejects.toThrow(/already passed/);
  });

  it("cancels a waiting post and frees its calendar entry", async () => {
    const p = await schedule("Cancel me");
    await posts.cancel(me, p.id);
    await at(p.scheduledFor);
    expect(platform.sent).toEqual([]);
    expect((await postRow(p.id)).status).toBe("cancelled");
    const item = (await calendar()).find((x) => x.id === p.planItemId)!;
    expect(item.status).toBe("ready");
    expect(item.post).toBeUndefined();
  });

  it("posts now on request, still exactly what was approved", async () => {
    const p = await schedule("Right now please", 120);
    await posts.sendNow(me, p.id);
    await runner.idle();
    await at(now);
    expect(platform.sent).toEqual(["Right now please"]);
  });

  it("tries again when nothing reached the platform", async () => {
    const p = await schedule("Busy Meta");
    platform.next = "retryable";
    await at(p.scheduledFor);
    expect((await postRow(p.id)).status).toBe("scheduled");
    platform.next = "ok";
    const [j] = await db().select().from(schema.job).where(eq(schema.job.uniqueKey, `publish:${p.id}`));
    await at(j.runAt);
    expect(platform.sent).toEqual(["Busy Meta"]);
  });

  it("tells the user, and doesn't retry, when the platform refuses", async () => {
    const p = await schedule("No account");
    platform.next = "refused";
    await at(p.scheduledFor);
    expect((await postRow(p.id)).status).toBe("failed");
    expect((await inThread()).at(-1)).toMatch(/didn't go out: No Instagram account is linked/);
  });

  it("doesn't post when the server has switched the platform off since approval", async () => {
    const p = await schedule("Switched off");
    allowed = new Set();
    await at(p.scheduledFor);
    expect(platform.sent).toEqual([]);
    expect((await postRow(p.id)).status).toBe("failed");
    expect((await inThread()).at(-1)).toMatch(/turned off on this server/);
  });

  it("finds a post that went out despite a timeout, instead of posting again", async () => {
    const p = await schedule("Timed out but live");
    platform.next = "maybe";
    platform.found = { id: "ig-9", url: "https://instagram.com/p/9" };
    await at(p.scheduledFor);
    expect(await postRow(p.id)).toMatchObject({ status: "published", externalId: "ig-9" });
  });

  it("asks the user, and never retries, when it can't tell whether it went out", async () => {
    const p = await schedule("Who knows");
    platform.next = "maybe";
    platform.found = undefined;
    await at(p.scheduledFor);
    expect((await postRow(p.id)).status).toBe("unsure");
    expect((await inThread()).at(-1)).toMatch(/may or may not have gone out/);
    platform.next = "ok";
    await at(new Date(p.scheduledFor.getTime() + 24 * 3_600_000));
    expect(platform.sent).toEqual([]);
  });

  it("checks before posting again after a restart cut it off mid-post", async () => {
    const p = await schedule("Cut off");
    await db().update(schema.post).set({ status: "posting" }).where(eq(schema.post.id, p.id));
    await db()
      .update(schema.job)
      .set({ status: "running", attempts: 1, lockedUntil: new Date(p.scheduledFor.getTime() - 1) })
      .where(eq(schema.job.uniqueKey, `publish:${p.id}`));
    platform.found = { id: "ig-7" };
    await at(p.scheduledFor);
    expect(platform.sent).toEqual([]);
    expect(await postRow(p.id)).toMatchObject({ status: "published", externalId: "ig-7" });
  });
});
