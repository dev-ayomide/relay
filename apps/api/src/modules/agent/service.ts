import { createUIMessageStream, generateId, readUIMessageStream, safeValidateUIMessages, toUIMessageStream } from "ai";
import { BROWSER_TOOL_NAMES, BROWSER_TOOL_OUTPUTS, type BrowserToolName } from "@relay/shared/browser-tools";
import { titleFrom, withApproval, withToolOutput } from "@relay/shared/messages";
import { nodePartSchema, type ProjectContext } from "@relay/shared/schemas";
import type { RelayUIMessage } from "@relay/shared/ui";
import type { Me } from "@relay/shared/workspace";
import { env } from "@/config/env";
import { logger } from "@/config/logger";
import { AppError, errorDetails, reportError } from "@/http";
import { SocialRepository, type LinkedAccounts } from "@/modules/connect/repository";
import { ProjectRepository, type ProjectRow } from "@/modules/projects/repository";
import { memoryWorker } from "@/modules/memory/background";
import { BUDGETS } from "@/modules/memory/budget";
import { textOf } from "@/modules/memory/context";
import { MemoryService } from "@/modules/memory/service";
import { ThreadRepository } from "@/modules/threads/repository";
import { optional } from "@/utils/attempt";
import { nowLine, zoneOr } from "@/utils/time";
import { createRelayAgent } from "./agent";
import { agentInstructions } from "./instructions";
import { pickTools } from "./phases";
import type { RunBody } from "./dto";
import { runHub, type Chunk, type LiveRun } from "./hub";
import { RunRepository } from "./repository";

// The response is already streaming by now, so failures travel inside the stream.
const onError = (e: unknown) => reportError("Agent run failed", e).message;

/** How often a growing message is saved, so a crash loses at most this much of it. */
const SAVE_EVERY_MS = 1_500;

export class AgentService {
  constructor(
    private threads = new ThreadRepository(),
    private projects = new ProjectRepository(),
    private social = new SocialRepository(),
    private runs = new RunRepository(),
    private memory = new MemoryService(),
  ) {}

  /**
   * Starts a run in a thread and hands it to the run hub. The run belongs to the server from here:
   * closing the tab doesn't stop it; only `stop` does.
   */
  start = async (body: RunBody, me: Me): Promise<LiveRun> => {
    const found = await this.threads.get(me.workspace.id, body.threadId);
    if (!found) throw new AppError("not_found", "That chat doesn't exist.");
    const { thread, project } = found;
    const release = runHub.claim(thread.id);
    try {
      let history = await this.threads.messages(thread.id);
      let base: RelayUIMessage | null = null;
      let said: RelayUIMessage | undefined;

      if ("message" in body) {
        const user: RelayUIMessage = { id: generateId(), role: "user", parts: [{ type: "text", text: body.message.text }] };
        said = user;
        await this.threads.saveMessage(thread.id, user);
        history = [...history, user];
        await this.threads.touch(thread.id, thread.title === "New chat" ? { title: titleFrom(body.message.text) } : {});
      } else {
        base = this.answer(history.at(-1), body);
        history = [...history.slice(0, -1), base];
        await this.threads.saveMessage(thread.id, base);
      }

      const valid = await safeValidateUIMessages<RelayUIMessage>({ messages: history, dataSchemas: { node: nodePartSchema } });
      if (!valid.success) throw new AppError("bad_request", "This chat's history couldn't be read. Start a new chat.", { cause: valid.error });

      const accounts = await this.social.forProject(project.id);
      const runId = await this.runs.create(project.id, thread.id);
      const controller = new AbortController();
      const stream = this.stream(valid.data, project, accounts, runId, thread.id, controller.signal, !("message" in body), me.workspace.timezone);
      const [forBrowsers, forDb] = stream.tee();
      const run = runHub.start({ id: runId, threadId: thread.id, workspaceId: me.workspace.id, base, controller, stream: forBrowsers });
      void this.persist(run, thread.id, base, forDb).then((status) => {
        // Memory work that needs a model happens only now, after the reply.
        if (status !== "failed") void memoryWorker.afterReply({ projectId: project.id, threadId: thread.id, runId, said });
      });
      return run;
    } finally {
      release();
    }
  };

  /**
   * A run the agent starts on its own, woken by a signal. The brief goes to the model only: it's
   * never saved in the chat, and memory can't learn from it (it may quote outside text, like a
   * competitor's caption). Resolves with how the run ended, once its message is saved.
   */
  startBackground = async (o: { projectId: string; threadId: string; workspaceId: string; timezone: string; brief: string; trigger: "signal" | "schedule"; signalId?: string }) => {
    const project = await this.projects.byId(o.projectId);
    if (!project) throw new AppError("not_found", "That project doesn't exist.");
    const release = runHub.claim(o.threadId);
    let started: { run: LiveRun; saved: Promise<"done" | "failed" | "stopped"> };
    try {
      const history = await this.threads.messages(o.threadId);
      const brief: RelayUIMessage = { id: generateId(), role: "user", parts: [{ type: "text", text: o.brief }] };
      const valid = await safeValidateUIMessages<RelayUIMessage>({ messages: [...history, brief], dataSchemas: { node: nodePartSchema } });
      if (!valid.success) throw new AppError("bad_request", "This chat's history couldn't be read.", { cause: valid.error });
      const accounts = await this.social.forProject(project.id);
      const runId = await this.runs.create(project.id, o.threadId, { trigger: o.trigger, signalId: o.signalId });
      const controller = new AbortController();
      const stream = this.stream(valid.data, project, accounts, runId, o.threadId, controller.signal, false, o.timezone, true);
      const [forBrowsers, forDb] = stream.tee();
      const run = runHub.start({ id: runId, threadId: o.threadId, workspaceId: o.workspaceId, base: null, controller, stream: forBrowsers });
      started = { run, saved: this.persist(run, o.threadId, null, forDb) };
    } finally {
      release();
    }
    return started;
  };

  stop = async (run: LiveRun) => {
    runHub.stop(run);
    await Promise.race([run.finished, new Promise((r) => setTimeout(r, 10_000))]);
  };

  /** The last assistant message with the user's answer applied, or a refusal if it wasn't waiting for one. */
  private answer(last: RelayUIMessage | undefined, body: Exclude<RunBody, { message: unknown }>): RelayUIMessage {
    if (!last || last.role !== "assistant") throw new AppError("bad_request", "Nothing in this chat is waiting for an answer.");
    if ("approval" in body) {
      const { approvalId, approved, reason } = body.approval;
      const waiting = last.parts.some((p) => "approval" in p && p.state === "approval-requested" && p.approval?.id === approvalId);
      if (!waiting) throw new AppError("bad_request", "That approval has already been answered.");
      return withApproval(last, approvalId, approved, reason ?? (approved ? undefined : "The user chose not to post this."));
    }
    const { toolCallId, output } = body.toolResult;
    const part = last.parts.find((p) => "toolCallId" in p && p.toolCallId === toolCallId && p.state === "input-available");
    const name = part?.type.slice("tool-".length) as BrowserToolName | undefined;
    if (!name || !(BROWSER_TOOL_NAMES as string[]).includes(name)) throw new AppError("bad_request", "That step has already been answered.");
    const parsed = BROWSER_TOOL_OUTPUTS[name].safeParse(output);
    if (!parsed.success) throw new AppError("bad_request", "That answer couldn't be read.");
    return withToolOutput(last, toolCallId, parsed.data);
  }

  private stream(messages: RelayUIMessage[], project: ProjectRow, accounts: LinkedAccounts, runId: string, threadId: string, signal: AbortSignal, resuming: boolean, timezone: string, background = false) {
    const tz = zoneOr(timezone);
    const context = toContext(project, accounts);
    const tiktok = accounts.tiktok;
    const users = messages.filter((m) => m.role === "user");
    const pick = pickTools("chat", { latest: users.length ? textOf(users.at(-1)!) : undefined, resuming, hasProfile: !!context.profile });
    logger.info("Run tools", { runId, groups: pick.groups.join(",") });
    return createUIMessageStream<RelayUIMessage>({
      execute: async ({ writer }) => {
        const prompt = await this.memory.assemble("chat", { project: context, threadId, messages, instructions: `${agentInstructions(context, pick.tools)}\n\nNow: ${nowLine(new Date(), tz)}. Times the user gives are in this time zone.`, runId });
        context.rules = prompt.rules;
        void this.memory.saveUsage(runId, { ...prompt.usage, toolRoom: BUDGETS.chat.toolRoom });
        const agent = createRelayAgent(
          {
            writer,
            project: context,
            accounts,
            origin: env.appUrl,
            threadId,
            timezone: tz,
            freshTikTok: (s) => {
              if (!tiktok) throw new AppError("not_configured", "No TikTok account is linked.");
              return this.social.freshTikTok(tiktok.accountId, s);
            },
            // A background run's "user" message is Relay's own brief: memory may only learn from what the user wrote.
            memory: background
              ? { service: this.memory, runId, said: users.slice(0, -1).map(textOf).join("\n"), latest: "" }
              : { service: this.memory, runId, said: users.map(textOf).join("\n"), latest: users.length ? textOf(users.at(-1)!) : "", messageId: users.at(-1)?.id },
          },
          { system: prompt.system, toolRoom: BUDGETS.chat.toolRoom, tools: pick.tools },
          {
            runId,
            projectId: project.id,
            runs: this.runs,
            updateStudio: (fn) => this.projects.updateStudio(project.id, fn),
            setProfile: (p) => this.projects.setProfile(project.id, p),
            index: (id, text) => this.memory.indexArtifact(id, text),
          },
        );
        const result = await agent.stream({ messages: prompt.messages, abortSignal: signal });
        writer.merge(
          toUIMessageStream({
            stream: result.stream,
            // Lets an answered approval or browser tool result finish inside the same message.
            originalMessages: messages,
            sendReasoning: false,
            // Tool errors are already visitor-safe: runOnNode turns them into AppErrors.
            redactToolErrors: false,
            onError,
          }),
        );
      },
      onError,
    }) as ReadableStream<Chunk>;
  }

  /** Follows the run's message as it grows and keeps the database up to date, then closes the run. */
  private async persist(run: LiveRun, threadId: string, base: RelayUIMessage | null, stream: ReadableStream<Chunk>) {
    let latest: RelayUIMessage | undefined;
    let saved: RelayUIMessage | undefined;
    let lastSave = 0;
    let failure: string | undefined;
    const save = async () => {
      if (!latest || latest === saved) return;
      const m = latest;
      saved = m;
      lastSave = Date.now();
      await optional("Saving a message", () => this.threads.saveMessage(threadId, m));
    };
    try {
      for await (const m of readUIMessageStream<RelayUIMessage>({ stream, message: base ?? undefined, onError: (e) => (failure = e instanceof Error ? e.message : String(e)) })) {
        latest = m;
        if (Date.now() - lastSave > SAVE_EVERY_MS) await save();
      }
    } catch (e) {
      failure = errorDetails(e).message as string;
    }
    await save();
    const status = run.controller.signal.aborted ? "stopped" : failure ? "failed" : "done";
    await optional("Closing a run", () => this.runs.finish(run.id, status, { messageId: latest?.id, error: failure?.slice(0, 500) }));
    await optional("Touching a thread", () => this.threads.touch(threadId));
    logger.info(`Run ${status}`, { runId: run.id });
    return status;
  }
}

/** What the agent is told about the project: the database's copy, and which accounts really work. */
export function toContext(p: ProjectRow, accounts: LinkedAccounts): ProjectContext {
  const calendar = (p.studio.calendar ?? []).slice(0, 14).map(({ id, day, time, platform, format, title, caption, status, post }) => ({ id, day, time, platform, format, title, ...(caption ? { caption } : {}), status: post?.status === "scheduled" ? `scheduled for ${post.at}` : status }));
  const connected = (["facebook", "instagram", "tiktok"] as const).filter((x) => !!accounts[x]);
  return { id: p.id, name: p.name, url: p.url, tagline: p.tagline, connected, profile: p.profile ?? undefined, goals: p.goals ?? undefined, calendar };
}
