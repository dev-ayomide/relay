import type { WorkspaceEvent } from "@relay/shared/workspace";
import { db } from "@/db/client";
import { project } from "@/db/schema";
import { eq } from "drizzle-orm";

type Listener = (e: WorkspaceEvent) => void;

/**
 * Live news for open apps, kept in memory: the API is one process, so a new message from the agent
 * reaches the browser at once, with no database polling. A closed app catches up on next load.
 */
export class EventBus {
  private listeners = new Map<string, Set<Listener>>();

  subscribe(workspaceId: string, l: Listener) {
    const set = this.listeners.get(workspaceId) ?? new Set();
    set.add(l);
    this.listeners.set(workspaceId, set);
    return () => {
      set.delete(l);
      if (!set.size) this.listeners.delete(workspaceId);
    };
  }

  publish(workspaceId: string, e: WorkspaceEvent) {
    for (const l of this.listeners.get(workspaceId) ?? []) l(e);
  }

  /** Publishes to the workspace that owns a project. */
  async toProject(projectId: string, e: WorkspaceEvent) {
    if (!this.listeners.size) return;
    const [p] = await db().select({ workspaceId: project.workspaceId }).from(project).where(eq(project.id, projectId));
    if (p) this.publish(p.workspaceId, e);
  }
}

export const events = new EventBus();
