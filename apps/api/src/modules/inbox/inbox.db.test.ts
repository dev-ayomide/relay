import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** The Suggest job with a stand-in agent: no model is called. */
describe.skipIf(!process.env.DATABASE_URL)("inbox", async () => {
  const { db, closeDb } = await import("@/db/client");
  const schema = await import("@/db/schema");
  const { eq } = await import("drizzle-orm");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { JobRunner } = await import("@/modules/schedule/runner");
  const { WakeService } = await import("@/modules/wake/service");
  const { InboxService } = await import("./service");
  const { ThreadRepository } = await import("@/modules/threads/repository");
  const { events } = await import("./events");
  const { threadSummary } = await import("@/modules/projects/service");

  const tag = randomBytes(4).toString("hex");
  const now = new Date();
  const threads = new ThreadRepository();
  const briefs: string[] = [];
  const agent = {
    startBackground: async (o: { threadId: string; projectId: string; brief: string; signalId?: string; trigger: "signal" | "schedule" }) => {
      briefs.push(o.brief);
      const [r] = await db().insert(schema.run).values({ projectId: o.projectId, threadId: o.threadId, trigger: o.trigger, signalId: o.signalId, status: "done" }).returning();
      await threads.saveMessage(o.threadId, { id: `draft-${r.id}`, role: "assistant", parts: [{ type: "text", text: "Here's a follow-up draft." }] });
      return { run: {} as never, saved: Promise.resolve("done" as const) };
    },
  };
  const inbox = new InboxService(agent as never, threads);
  const wake = new WakeService(new JobRunner(() => now), undefined, undefined, () => now);
  let workspaceId: string;
  let projectId: string;

  beforeAll(async () => {
    await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../../../drizzle", import.meta.url)) });
    const [u] = await db().insert(schema.appUser).values({ username: `inbox-${tag}`, passwordHash: "x" }).returning();
    const [w] = await db().insert(schema.workspace).values({ userId: u.id }).returning();
    workspaceId = w.id;
    const [p] = await db().insert(schema.project).values({ workspaceId, name: "Tempo" }).returning();
    projectId = p.id;
  });

  afterAll(async () => {
    await db().delete(schema.job).where(eq(schema.job.projectId, projectId));
    await db().delete(schema.appUser).where(eq(schema.appUser.username, `inbox-${tag}`));
    await closeDb();
  });

  it("starts a chat from the agent, unread, and says why before the draft", async () => {
    const heard: unknown[] = [];
    const stop = events.subscribe(workspaceId, (e) => heard.push(e));
    const [id] = await wake.example(projectId);
    const job = { payload: { suggestionId: id } } as never;
    await inbox.suggest(job);
    stop();

    const [s] = await db().select().from(schema.suggestion).where(eq(schema.suggestion.id, id));
    expect(s.status).toBe("sent");
    const [t] = await db().select().from(schema.thread).where(eq(schema.thread.id, s.threadId!));
    expect(t).toMatchObject({ startedBy: "agent", title: "Example suggestion" });
    expect(threadSummary(t).unread).toBe(true);
    const msgs = await threads.messages(t.id);
    expect(msgs.map((m) => (m.parts[0] as { text: string }).text)).toEqual([expect.stringMatching(/^Example: a post of yours/), "Here's a follow-up draft."]);
    expect(briefs[0]).toContain("example signal from a demo control");
    expect(heard).toContainEqual(expect.objectContaining({ type: "thread", threadId: t.id, startedBy: "agent" }));

    // Run again (a retry after a restart): nothing is repeated.
    await db().update(schema.suggestion).set({ status: "preparing" }).where(eq(schema.suggestion.id, id));
    await inbox.suggest(job);
    expect(await threads.messages(t.id)).toHaveLength(2);
    expect(briefs).toHaveLength(1);
  });

  it("'Not now' lowers the next suggestion of the same kind", async () => {
    const me = { workspace: { id: workspaceId } } as never;
    const [first] = await db().select().from(schema.suggestion).where(eq(schema.suggestion.projectId, projectId));
    await inbox.answer(me, first.id, "dismissed");
    await wake.raise(projectId, [{ kind: "example", key: `again-${tag}`, importance: 0.7, urgency: 1, certainty: 1, summary: "again" }]);
    const [sig] = await db().select().from(schema.signal).where(eq(schema.signal.key, `again-${tag}`));
    expect(sig).toMatchObject({ status: "dropped", score: 0.35 });
  });
});
