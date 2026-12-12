import { and, desc, eq, max } from "drizzle-orm";
import { db } from "@/db/client";
import { artifact, artifactLink, project, run, runStep, workspace } from "@/db/schema";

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

  /** The message a run writes, recorded as soon as it's first saved, so a restart can find it. */
  setMessage = async (id: string, messageId: string) => {
    await db().update(run).set({ messageId }).where(eq(run.id, id));
  };

  /** A run with what's needed to carry it on: its workspace and the owner's time zone. */
  forResume = async (id: string) => {
    const [row] = await db()
      .select({ run, workspaceId: project.workspaceId, timezone: workspace.timezone })
      .from(run)
      .innerJoin(project, eq(project.id, run.projectId))
      .innerJoin(workspace, eq(workspace.id, project.workspaceId))
      .where(eq(run.id, id));
    return row;
  };

  /** Runs that were going when the server stopped: a crash, or a deploy that outlasted the wait. */
  interrupted = async () =>
    db()
      .select({ id: run.id, trigger: run.trigger })
      .from(run)
      .where(eq(run.status, "running"));

  /** Opens a run again to carry on after a restart. */
  reopen = async (id: string) => {
    await db().update(run).set({ status: "running", error: null, finishedAt: null }).where(eq(run.id, id));
  };

  /** Steps a restart cut off: their tools, which are marked failed so they're done again. */
  closeOpenSteps = async (runId: string) => {
    const rows = await db()
      .update(runStep)
      .set({ status: "failed", error: "The server restarted during this step.", finishedAt: new Date() })
      .where(and(eq(runStep.runId, runId), eq(runStep.status, "running")))
      .returning({ tool: runStep.tool });
    return rows.map((r) => r.tool);
  };

  /** The highest step number this run used, so a resumed run numbers on from it. */
  lastStep = async (runId: string) => {
    const [row] = await db().select({ n: max(runStep.n) }).from(runStep).where(eq(runStep.runId, runId));
    return row?.n ?? 0;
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
