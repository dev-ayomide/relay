import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { artifact, artifactLink, run, runStep } from "@/db/schema";

type RunStatus = (typeof run.$inferSelect)["status"];

export class RunRepository {
  create = async (projectId: string, threadId: string, o: { trigger?: "chat" | "schedule" | "signal"; signalId?: string } = {}) => {
    const [row] = await db()
      .insert(run)
      .values({ projectId, threadId, trigger: o.trigger ?? "chat", signalId: o.signalId })
      .returning({ id: run.id });
    return row.id;
  };

  finish = async (id: string, status: RunStatus, fields: { messageId?: string; error?: string } = {}) => {
    await db()
      .update(run)
      .set({ status, ...fields, finishedAt: new Date() })
      .where(eq(run.id, id));
  };

  /** Runs that were going when the server stopped. Phase 4 resumes them; for now they're marked failed. */
  failInterrupted = async () => {
    const rows = await db()
      .update(run)
      .set({ status: "failed", error: "The server restarted during this run.", finishedAt: new Date() })
      .where(eq(run.status, "running"))
      .returning({ id: run.id });
    return rows.length;
  };

  startStep = async (runId: string, n: number, tool: string, toolCallId: string, input: unknown) => {
    const [row] = await db().insert(runStep).values({ runId, n, tool, toolCallId, input }).returning({ id: runStep.id });
    return row.id;
  };

  finishStep = async (id: string, fields: { status: "done" | "failed"; resultRef?: string; error?: string }) => {
    await db()
      .update(runStep)
      .set({ ...fields, finishedAt: new Date() })
      .where(eq(runStep.id, id));
  };

  saveArtifact = async (a: { projectId: string; runId: string; type: string; title: string; ref?: string; body: unknown }) => {
    const [row] = await db().insert(artifact).values(a).returning({ id: artifact.id });
    return row.id;
  };

  /** Link to the newest artifact of this project with that outside id (e.g. a post → its video). */
  linkByRef = async (projectId: string, fromId: string, ref: string, relation: string) => {
    const [to] = await db()
      .select({ id: artifact.id })
      .from(artifact)
      .where(and(eq(artifact.projectId, projectId), eq(artifact.ref, ref)))
      .orderBy(desc(artifact.createdAt))
      .limit(1);
    if (to && to.id !== fromId) await db().insert(artifactLink).values({ fromId, toId: to.id, relation }).onConflictDoNothing();
  };
}
