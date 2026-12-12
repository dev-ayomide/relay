import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** What the agent sets up for later (watches, follow-ups, suggestions) against a real Postgres. No model, no scraping. */
describe.skipIf(!process.env.DATABASE_URL)("acting later", async () => {
  const { db, closeDb } = await import("@/db/client");
  const schema = await import("@/db/schema");
  const { and, eq } = await import("drizzle-orm");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { JobRunner } = await import("@/modules/schedule/runner");
  const { WakeService } = await import("./service");
  const { InboxService } = await import("@/modules/inbox/service");
  const { ThreadRepository } = await import("@/modules/threads/repository");

  const tag = randomBytes(4).toString("hex");
  let now = new Date("2026-12-14T09:00:00Z");
  const runner = new JobRunner(() => now);
  const wake = new WakeService(runner, undefined, undefined, () => now);
  const threads = new ThreadRepository();
  const briefs: string[] = [];
  const agent = {
    resume: async () => null,
    startBackground: async (o: { threadId: string; projectId: string; brief: string; signalId?: string; trigger: "signal" | "schedule" }) => {
      briefs.push(o.brief);
      await db().insert(schema.run).values({ projectId: o.projectId, threadId: o.threadId, trigger: o.trigger, signalId: o.signalId, status: "done" });
      return { run: {} as never, saved: Promise.resolve("done" as const) };
    },
  };
  const inbox = new InboxService(agent as never, threads);
  let workspaceId: string;
  const projects: string[] = [];
  const newProject = async () => {
    const [p] = await db().insert(schema.project).values({ workspaceId, name: `Tempo ${projects.length}` }).returning();
    projects.push(p.id);
    return p.id;
  };

  beforeAll(async () => {
    await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../../../drizzle", import.meta.url)) });
    const [u] = await db().insert(schema.appUser).values({ username: `later-${tag}`, passwordHash: "x" }).returning();
    const [w] = await db().insert(schema.workspace).values({ userId: u.id, timezone: "Africa/Lagos" }).returning();
    workspaceId = w.id;
  });

  afterAll(async () => {
    for (const id of projects) await db().delete(schema.job).where(eq(schema.job.projectId, id));
    await db().delete(schema.appUser).where(eq(schema.appUser.username, `later-${tag}`));
    await closeDb();
  });

  it("starts and stops watches, keeps a stopped one stopped when memory names it, and stops at five", async () => {
    const p = await newProject();
    expect((await wake.startWatch(p, { kind: "account", value: "https://www.tiktok.com/@Rival.App" })).value).toBe("rival.app");
    expect((await wake.startWatch(p, { kind: "topic", value: "#Time Blocking" })).watching.map((w) => w.value)).toEqual(["rival.app", "time blocking"]);
    expect(await wake.startWatch(p, { kind: "account", value: "@rival.app" })).toMatchObject({ added: false });

    await wake.stopWatch(p, { kind: "account", value: "@rival.app" });
    await db().insert(schema.memory).values({ projectId: p, kind: "entity", text: "Competitor: @rival.app", source: "user" });
    await wake.syncWatches(p);
    expect((await wake.watching(p)).map((w) => w.value)).toEqual(["time blocking"]);

    for (const v of ["a1", "a2", "a3", "a4"]) await wake.startWatch(p, { kind: "account", value: v });
    expect(await wake.startWatch(p, { kind: "account", value: "a5" })).toMatchObject({ added: false, full: true });
    await expect(wake.startWatch(p, { kind: "account", value: "not a handle!" })).rejects.toThrow("isn't a TikTok handle");
  });

  it("sets, lists and cancels follow-ups, within ten minutes to thirty days ahead", async () => {
    const p = await newProject();
    const at = new Date("2026-12-17T08:00:00Z");
    const f = await wake.setFollowUp(p, { note: "Check how the carousel did", at, timezone: "Africa/Lagos" });
    expect(await wake.followUps(p)).toEqual([{ id: f.id, note: "Check how the carousel did", at: at.toISOString() }]);
    await expect(wake.setFollowUp(p, { note: "x", at: new Date(now.getTime() + 60_000), timezone: "UTC" })).rejects.toThrow("10 minutes");
    await expect(wake.setFollowUp(p, { note: "x", at: new Date("2027-02-01T00:00:00Z"), timezone: "UTC" })).rejects.toThrow("30 days");
    expect(await wake.cancelFollowUp(p, "nope")).toBe(false);
    expect(await wake.cancelFollowUp(p, f.id)).toBe(true);
    expect(await wake.followUps(p)).toEqual([]);
  });

  it("brings a due follow-up back in the chat that set it, through the judge", async () => {
    const p = await newProject();
    const t = await threads.create(p);
    const f = await wake.setFollowUp(p, { note: "Check how the carousel did", at: new Date("2026-12-15T08:00:00Z"), threadId: t.id, timezone: "Africa/Lagos" });
    const [j] = await db().select().from(schema.job).where(eq(schema.job.uniqueKey, `follow_up:${f.id}`));

    now = new Date("2026-12-15T08:00:00Z");
    await wake.followUp(j);
    const [s] = await db().select().from(schema.suggestion).where(and(eq(schema.suggestion.projectId, p), eq(schema.suggestion.kind, "follow_up")));
    expect(s.status).toBe("preparing");

    await inbox.suggest({ payload: { suggestionId: s.id } } as never);
    const [after] = await db().select().from(schema.suggestion).where(eq(schema.suggestion.id, s.id));
    expect(after).toMatchObject({ status: "sent", threadId: t.id });
    const said = (await threads.messages(t.id)).map((m) => (m.parts[0] as { text: string }).text);
    expect(said[0]).toMatch(/^Following up, as I said I would on .*: Check how the carousel did$/);
    expect(briefs.at(-1)).toContain("You set this follow-up yourself");
  });

  it("puts the agent's own proposal through the judge, and doesn't send the same one twice", async () => {
    const p = await newProject();
    expect(await wake.suggestFromAgent(p, { title: "A follow-up to the to-do list post", why: "It's at 3× your normal.", when: "today" })).toEqual({ status: "queued" });
    expect((await wake.suggestFromAgent(p, { title: "A follow-up to the to-do list post!", why: "Again.", when: "today" })).status).toBe("dropped");
  });
});
