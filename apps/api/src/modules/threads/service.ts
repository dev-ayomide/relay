import type { Me, ThreadView } from "@relay/shared/workspace";
import { AppError } from "@/http/errors";
import { runHub } from "@/modules/agent/hub";
import { threadSummary } from "@/modules/projects/service";
import { ThreadRepository } from "./repository";

export class ThreadService {
  constructor(private threads = new ThreadRepository()) {}

  private find = async (me: Me, id: string) => {
    const found = await this.threads.get(me.workspace.id, id);
    if (!found) throw new AppError("not_found", "That chat doesn't exist.");
    return found;
  };

  /** The whole chat. Opening it marks it read. */
  get = async (me: Me, id: string): Promise<ThreadView> => {
    const { thread } = await this.find(me, id);
    const messages = await this.threads.messages(thread.id);
    await this.threads.markRead(thread.id);
    return { thread: { ...threadSummary(thread), unread: false }, projectId: thread.projectId, messages };
  };

  rename = async (me: Me, id: string, title: string) => {
    await this.find(me, id);
    await this.threads.rename(id, title);
    return { ok: true };
  };

  remove = async (me: Me, id: string) => {
    await this.find(me, id);
    runHub.activeIn(id)?.controller.abort();
    await this.threads.remove(id);
    return { ok: true };
  };
}
