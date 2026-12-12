import type { Me, Platform, ProjectView, SuggestionInfo, ThreadSummary } from "@relay/shared/workspace";
import { inboxService } from "@/modules/inbox/service";
import { db } from "@/db/client";
import { AppError } from "@/http/errors";
import { runHub } from "@/modules/agent/hub";
import { SocialRepository } from "@/modules/connect/repository";
import { ThreadRepository, type ThreadRow } from "@/modules/threads/repository";
import type { CreateProjectBody, UpdateProjectBody } from "./dto";
import { ProjectRepository, type ProjectRow } from "./repository";

export const threadSummary = (t: ThreadRow): ThreadSummary => ({
  id: t.id,
  title: t.title,
  startedBy: t.startedBy,
  createdAt: t.createdAt.toISOString(),
  updatedAt: t.updatedAt.toISOString(),
  // A chat the agent started counts as new until it's opened.
  unread: t.lastReadAt ? t.lastReadAt < t.updatedAt : t.startedBy === "agent",
  runId: runHub.activeIn(t.id)?.id,
});

const view = (p: ProjectRow, connected: Platform[], threads: ThreadRow[], suggestions = new Map<string, SuggestionInfo>()): ProjectView => ({
  id: p.id,
  name: p.name,
  url: p.url,
  tagline: p.tagline,
  color: p.color,
  profile: p.profile ?? undefined,
  goals: p.goals ?? undefined,
  connected,
  studio: p.studio,
  threads: threads.filter((t) => t.projectId === p.id).map((t) => ({ ...threadSummary(t), suggestion: suggestions.get(t.id) })),
});

export class ProjectService {
  constructor(
    private projects = new ProjectRepository(),
    private threads = new ThreadRepository(),
    private social = new SocialRepository(),
  ) {}

  list = async (me: Me) => {
    const rows = await this.projects.list(me.workspace.id);
    const ids = rows.map((p) => p.id);
    const [platforms, threads] = await Promise.all([this.social.platformsByProject(ids), this.projects.threadsOf(ids)]);
    const suggestions = await inboxService.forThreads(threads.filter((t) => t.startedBy === "agent").map((t) => t.id));
    return rows.map((p) => view(p, platforms.get(p.id) ?? [], threads, suggestions));
  };

  get = async (me: Me, id: string) => {
    const p = await this.projects.get(me.workspace.id, id);
    if (!p) throw new AppError("not_found", "That project doesn't exist.");
    return p;
  };

  /** A new project with one empty chat, linked to the accounts the user picked (if they have them). */
  create = async (me: Me, body: CreateProjectBody) => {
    const { p, thread } = await db().transaction(async (tx) => {
      const p = await this.projects.create(me.workspace.id, body, {}, tx);
      const thread = await this.threads.create(p.id, {}, tx);
      return { p, thread };
    });
    for (const platform of body.connected) {
      const account = await this.social.usableOn(me.user.id, me.workspace.id, platform);
      if (account) await this.social.link(p.id, account, platform);
    }
    const platforms = await this.social.platformsByProject([p.id]);
    return view(p, platforms.get(p.id) ?? [], [thread]);
  };

  update = async (me: Me, id: string, patch: UpdateProjectBody) => {
    const p = await this.projects.update(me.workspace.id, id, patch);
    if (!p) throw new AppError("not_found", "That project doesn't exist.");
    return { ok: true };
  };

  remove = async (me: Me, id: string) => {
    const p = await this.get(me, id);
    for (const t of await this.projects.threadsOf([p.id])) runHub.activeIn(t.id)?.controller.abort();
    await this.projects.remove(me.workspace.id, id);
    return { ok: true };
  };

  newThread = async (me: Me, projectId: string) => {
    const p = await this.get(me, projectId);
    return threadSummary(await this.threads.create(p.id));
  };
}
