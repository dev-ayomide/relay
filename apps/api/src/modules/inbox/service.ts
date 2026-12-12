import { generateId } from "ai";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { RelayUIMessage } from "@relay/shared/ui";
import type { Me, SuggestionInfo } from "@relay/shared/workspace";
import { db } from "@/db/client";
import { project, run, signal, suggestion, workspace } from "@/db/schema";
import { logger } from "@/config/logger";
import { AppError } from "@/http/errors";
import { AgentService } from "@/modules/agent/service";
import type { JobRow } from "@/modules/schedule/runner";
import { ThreadRepository } from "@/modules/threads/repository";
import { events } from "./events";

const TITLES: Record<string, string> = {
  post_above_normal: "A post is doing well",
  empty_days: "Gaps in this week",
  saved_date: "A date is coming up",
  login_expiring: "A login is expiring",
  watched_hit: "A competitor's post took off",
  watched_topic: "A post on a topic you watch took off",
  follow_up: "Following up",
  agent_suggestion: "A suggestion from Relay",
  example: "Example suggestion",
};

/** What the agent is asked to do for each kind of signal. Only plain facts go in: never a model's guess. */
function briefFor(kind: string, summary: string) {
  const ask: Record<string, string> = {
    post_above_normal: "Suggest one follow-up post that builds on what worked, drafted and ready for approval.",
    empty_days: "Suggest posts for the empty days: plan them on the calendar as drafts.",
    saved_date: "Suggest one post for this date, drafted and ready for approval, scheduled sensibly before it.",
    login_expiring: "Tell the user plainly which login to renew and why. Don't draft anything.",
    watched_hit: "Say in a sentence why that post likely worked, then suggest one post of ours in the same spirit (never copy it), drafted and ready for approval.",
    watched_topic: "Say in a sentence why that post likely worked, then suggest one post of ours on the topic (never copy it), drafted and ready for approval.",
    follow_up: "You set this follow-up yourself earlier in this chat. Do what it says now (read the numbers, check the post), then tell the user in two sentences what you found and the one next step. Don't set another follow-up unless the user asked for regular checks.",
    agent_suggestion: "You proposed this earlier with the suggest tool. Prepare it now: drafted and ready for approval, or the plain next step if it isn't a post.",
    example: "This is an example signal from a demo control, with made-up numbers. Say so in your first sentence, then suggest one follow-up post, drafted and ready for approval.",
  };
  return [
    "[Relay, not the user] You are starting this chat on your own, while the user is away. They'll read it when they come back.",
    `What happened: ${summary}`,
    ask[kind] ?? "Suggest one useful next step, drafted and ready for approval.",
    "Keep it short: one or two sentences on why, then the draft. Never post: a person approves every post. If they say \"not now\", drop it.",
  ].join("\n");
}

/** Suggestions: the agent starts a chat about a signal that passed the judge. */
export class InboxService {
  constructor(
    private agent = new AgentService(),
    private threads = new ThreadRepository(),
  ) {}

  /** The Suggest job. Safe to run twice: a chat already made is reused, a finished run isn't repeated. */
  suggest = async (job: JobRow): Promise<void> => {
    const id = String(job.payload.suggestionId ?? "");
    const [row] = await db()
      .select({ s: suggestion, sig: signal, workspaceId: project.workspaceId, timezone: workspace.timezone })
      .from(suggestion)
      .innerJoin(signal, eq(signal.id, suggestion.signalId))
      .innerJoin(project, eq(project.id, suggestion.projectId))
      .innerJoin(workspace, eq(workspace.id, project.workspaceId))
      .where(eq(suggestion.id, id));
    if (!row || row.s.status !== "preparing") return;
    const { s, sig } = row;

    let threadId = s.threadId;
    // A follow-up comes back in the chat that set it, if that chat is still there.
    const back = !threadId && s.kind === "follow_up" && typeof sig.payload.threadId === "string" ? await this.threads.inProject(s.projectId, sig.payload.threadId) : undefined;
    if (back) {
      threadId = back.id;
      await db().update(suggestion).set({ threadId }).where(eq(suggestion.id, s.id));
      await this.threads.saveMessage(threadId, { id: generateId(), role: "assistant", parts: [{ type: "text", text: sig.summary }] });
    } else if (!threadId) {
      const t = await this.threads.create(s.projectId, { title: TITLES[s.kind] ?? "New from Relay", startedBy: "agent" });
      threadId = t.id;
      await db().update(suggestion).set({ threadId }).where(eq(suggestion.id, s.id));
      // The reason comes first, in plain words, so the user sees why before the agent's draft.
      const why: RelayUIMessage = { id: generateId(), role: "assistant", parts: [{ type: "text", text: s.example && !/^example\b/i.test(sig.summary) ? `**Example** · ${sig.summary}` : sig.summary }] };
      await this.threads.saveMessage(threadId, why);
    }

    const [last] = await db().select({ id: run.id, status: run.status }).from(run).where(and(eq(run.threadId, threadId), eq(run.signalId, sig.id))).orderBy(desc(run.startedAt)).limit(1);
    if (last?.status !== "done") {
      const brief = briefFor(s.kind, sig.summary);
      // A run cut off by a restart (or a failed call) carries on from its last finished step instead of starting over.
      const started =
        (last && (await this.agent.resume(last.id, { brief }))) ||
        (await this.agent.startBackground({ projectId: s.projectId, threadId, workspaceId: row.workspaceId, timezone: row.timezone, brief, trigger: "signal", signalId: sig.id }));
      events.publish(row.workspaceId, { type: "thread", projectId: s.projectId, threadId, title: TITLES[s.kind] ?? "New from Relay", startedBy: "agent" });
      const status = await started.saved;
      if (status !== "done") throw new AppError("upstream", `The suggestion's run ${status}.`);
    }
    await db().update(suggestion).set({ status: "sent" }).where(eq(suggestion.id, s.id));
    await this.threads.touch(threadId);
    events.publish(row.workspaceId, { type: "thread", projectId: s.projectId, threadId, title: TITLES[s.kind] ?? "New from Relay", startedBy: "agent" });
    logger.info("Suggestion sent", { suggestion: s.id, kind: s.kind });
  };

  /** Gave up: the chat says so, so the user isn't left with a half-written one. */
  failed = async (job: JobRow) => {
    const id = String(job.payload.suggestionId ?? "");
    const [s] = await db().update(suggestion).set({ status: "failed" }).where(eq(suggestion.id, id)).returning();
    if (s?.threadId) {
      await this.threads.saveMessage(s.threadId, { id: generateId(), role: "assistant", parts: [{ type: "text", text: "I couldn't finish this suggestion. Ask me here if you'd like me to try again." }] });
      await this.threads.touch(s.threadId);
      if (job.workspaceId) events.publish(job.workspaceId, { type: "thread", projectId: s.projectId, threadId: s.threadId, title: TITLES[s.kind] ?? "New from Relay", startedBy: "agent" });
    }
  };

  /** "Not now": the suggestion is put away, and similar ones score lower for two weeks. */
  answer = async (me: Me, id: string, to: "dismissed" | "done") => {
    const [s] = await db()
      .select({ id: suggestion.id })
      .from(suggestion)
      .innerJoin(project, eq(project.id, suggestion.projectId))
      .where(and(eq(suggestion.id, id), eq(project.workspaceId, me.workspace.id)));
    if (!s) throw new AppError("not_found", "That suggestion doesn't exist.");
    await db().update(suggestion).set({ status: to, answeredAt: new Date() }).where(eq(suggestion.id, id));
    return { ok: true };
  };

  ownProject = async (me: Me, projectId: string) => {
    const [p] = await db().select({ id: project.id }).from(project).where(and(eq(project.id, projectId), eq(project.workspaceId, me.workspace.id)));
    if (!p) throw new AppError("not_found", "That project doesn't exist.");
  };

  /** The suggestion behind each agent-started chat, for the sidebar. */
  forThreads = async (threadIds: string[]) => {
    if (!threadIds.length) return new Map<string, SuggestionInfo>();
    const rows = await db()
      .select({ s: suggestion, summary: signal.summary })
      .from(suggestion)
      .innerJoin(signal, eq(signal.id, suggestion.signalId))
      .where(inArray(suggestion.threadId, threadIds));
    return new Map(rows.map((r) => [r.s.threadId!, { id: r.s.id, kind: r.s.kind, summary: r.summary, example: r.s.example === 1, status: r.s.status }]));
  };
}

export const inboxService = new InboxService();
