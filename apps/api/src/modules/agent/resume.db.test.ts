import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Carrying on after a restart, where no model is needed: steps, and never repeating a post. */
describe.skipIf(!process.env.DATABASE_URL)("resuming a run", async () => {
  const { db, closeDb } = await import("@/db/client");
  const schema = await import("@/db/schema");
  const { eq } = await import("drizzle-orm");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { AgentService } = await import("./service");
  const { RunRepository } = await import("./repository");
  const { ThreadRepository } = await import("@/modules/threads/repository");

  const tag = randomBytes(4).toString("hex");
  const runs = new RunRepository();
  const threads = new ThreadRepository();
  const agent = new AgentService(threads, undefined, undefined, runs);
  let projectId: string;

  beforeAll(async () => {
    await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../../../drizzle", import.meta.url)) });
    const [u] = await db().insert(schema.appUser).values({ username: `resume-${tag}`, passwordHash: "x" }).returning();
    const [w] = await db().insert(schema.workspace).values({ userId: u.id }).returning();
    const [p] = await db().insert(schema.project).values({ workspaceId: w.id, name: "Tempo" }).returning();
    projectId = p.id;
  });

  afterAll(async () => {
    await db().delete(schema.appUser).where(eq(schema.appUser.username, `resume-${tag}`));
    await closeDb();
  });

  it("doesn't repeat a post the restart cut off: it tells the user to check, and closes the run", async () => {
    const t = await threads.create(projectId);
    await threads.saveMessage(t.id, { id: `u-${tag}`, role: "user", parts: [{ type: "text", text: "Post it" }] });
    const partial = { id: `a-${tag}`, role: "assistant" as const, parts: [{ type: "tool-publish", toolCallId: "c1", state: "approval-responded", input: {} }] };
    await threads.saveMessage(t.id, partial as never);
    const runId = await runs.create(projectId, t.id);
    await runs.setMessage(runId, partial.id);
    await runs.startStep(runId, 1, "publish", "c1", {});

    expect(await agent.resume(runId)).toBeNull();

    const [r] = await db().select().from(schema.run).where(eq(schema.run.id, runId));
    expect(r.status).toBe("failed");
    const [step] = await db().select().from(schema.runStep).where(eq(schema.runStep.runId, runId));
    expect(step.status).toBe("failed");
    const last = (await threads.messages(t.id)).at(-1)!;
    expect(last.id).toBe(partial.id);
    expect(JSON.stringify(last.parts.at(-1))).toContain("can't tell whether it went out");
  });

  it("numbers new steps on from the last one, and finds runs a restart left open", async () => {
    const t = await threads.create(projectId);
    const runId = await runs.create(projectId, t.id);
    await runs.startStep(runId, 1, "write_brief", "c1", {});
    await runs.startStep(runId, 2, "draft_content", "c2", {});
    expect(await runs.lastStep(runId)).toBe(2);
    expect((await runs.interrupted()).map((r) => r.id)).toContain(runId);
    expect(await runs.closeOpenSteps(runId)).toEqual(["write_brief", "draft_content"]);
    expect(await runs.closeOpenSteps(runId)).toEqual([]);
  });
});
