import type { Dispatch } from "react";
import type { NodePart } from "@relay/shared/schemas";
import type { ActionKind, CanvasNode, Chat, Msg, Project, ToolCall } from "@/lib/types";
import { newId } from "./ids";

/** Thrown into a running request when the user stops it (or deletes / resets its chat). */
export class Cancelled extends Error {
  constructor() {
    super("cancelled");
    this.name = "Cancelled";
  }
}

export type ChatAction = { t: "chat"; pid: string; cid: string; fn: (c: Chat) => Chat };

export type RunnerDeps = {
  dispatch: Dispatch<ChatAction>;
  /** Generation per chat: bumping it cancels whatever is running in that chat. */
  gens: Record<string, number>;
  /** Resolvers for approval cards waiting on the user, by message id. */
  approvals: Record<string, (answer: string) => void>;
  getProject: (pid: string) => Project | undefined;
};

/**
 * Everything one request needs to draw into one chat: messages, canvas nodes, the status line.
 * Used by both the real agent (lib/runtime/agent-turn) and the scripted demo (lib/demo/actions).
 *
 * Canvas rule: each request becomes its own row off the agent; actions within a request chain
 * left to right. `last` is the node the next action hangs off.
 */
export function createRunner(deps: RunnerDeps, pid: string, cid: string, opts: { narrate: boolean; demoLabel: boolean }) {
  const g = (deps.gens[cid] ??= 0);
  const alive = () => deps.gens[cid] === g;
  const guard = () => {
    if (!alive()) throw new Cancelled();
  };
  const sleep = (ms: number) => new Promise<void>((res, rej) => setTimeout(() => (alive() ? res() : rej(new Cancelled())), ms));

  const upd = (fn: (c: Chat) => Chat) => deps.dispatch({ t: "chat", pid, cid, fn });
  const push = (msg: Msg) => upd((c) => ({ ...c, messages: [...c.messages, msg] }));
  const patch = (mid: string, fn: (m: Msg) => Msg) => upd((c) => ({ ...c, messages: c.messages.map((m) => (m.id === mid ? fn(m) : m)) }));
  /** Insert or replace by id, keeping the message's position. */
  const upsertMsg = (msg: Msg) =>
    upd((c) => {
      const i = c.messages.findIndex((m) => m.id === msg.id);
      if (i < 0) return { ...c, messages: [...c.messages, msg] };
      const messages = c.messages.slice();
      messages[i] = msg;
      return { ...c, messages };
    });
  const status = (s?: string) => upd((c) => ({ ...c, status: s }));
  const focus = (id: string) => upd((c) => ({ ...c, focus: { id, n: (c.focus?.n ?? 0) + 1 } }));
  const addNode = (n: CanvasNode) => upd((c) => (c.nodes.some((x) => x.id === n.id) ? c : { ...c, nodes: [...c.nodes, n] }));
  const setNode = (id: string, p: Partial<CanvasNode>) => upd((c) => ({ ...c, nodes: c.nodes.map((n) => (n.id === id ? { ...n, ...p } : n)) }));

  let last: string | null = null;
  let placed = 0;
  /** Parent chosen for each streamed node, decided once (outside the reducer, which must stay pure). */
  const parents = new Map<string, string>();

  /** A node streamed by a server tool: placed in this request's row the first time it's seen. */
  const upsertNode = (p: NodePart) => {
    const isNew = !parents.has(p.id);
    if (isNew) {
      parents.set(p.id, last ?? "agent");
      last = p.id;
      placed++;
    }
    const parent = parents.get(p.id)!;
    upd((c) => {
      const existing = c.nodes.find((n) => n.id === p.id);
      const next: CanvasNode = { id: p.id, kind: "action", parent: existing?.parent ?? parent, action: p.action, title: p.title, status: p.status, detail: p.detail, progress: p.progress, data: p.data ?? existing?.data };
      if (existing) return { ...c, nodes: c.nodes.map((n) => (n.id === p.id ? next : n)) };
      return { ...c, nodes: [...c.nodes, next], focus: isNew ? { id: p.id, n: (c.focus?.n ?? 0) + 1 } : c.focus };
    });
  };

  /** A node driven from the browser (scripted demo actions). */
  const action = (kind: ActionKind, title: string, detail: string, parent?: string) => {
    const nid = newId(kind);
    addNode({ id: nid, kind: "action", parent: parent ?? last ?? "agent", action: kind, title, status: "running", detail });
    last = nid;
    placed++;
    focus(nid);
    const tag = (d: string) => (opts.demoLabel ? `${d} · demo` : d);
    return {
      id: nid,
      step: (d: string, progress?: number) => setNode(nid, { detail: d, progress }),
      done: (d: string) => setNode(nid, { status: "done", detail: tag(d), progress: undefined }),
      wait: (d: string) => setNode(nid, { status: "waiting", detail: d }),
    };
  };

  /** Scripted narration. The real agent writes its own words, so in agent mode these are no-ops. */
  const say = async (text: string) => {
    if (!opts.narrate) return;
    push({ kind: "text", id: newId("t"), text });
    await sleep(300 + text.length * 5);
  };

  const think = async (steps: string[], per = 850) => {
    if (!opts.narrate) return;
    const mid = newId("th");
    push({ kind: "thinking", id: mid, steps: [steps[0]], done: false, startedAt: Date.now() });
    for (let i = 1; i < steps.length; i++) {
      await sleep(per);
      patch(mid, (m) => (m.kind === "thinking" ? { ...m, steps: steps.slice(0, i + 1) } : m));
    }
    await sleep(per);
    patch(mid, (m) => (m.kind === "thinking" ? { ...m, done: true, endedAt: Date.now() } : m));
    await sleep(250);
  };

  type Call = Omit<ToolCall, "id" | "status" | "startedAt"> & { ms: number; progressive?: boolean; onDone?: () => void; onTick?: (p: number) => void };
  /** Scripted tool rows that tick along on timers. */
  const tools = async (calls: Call[]) => {
    const mid = newId("tc");
    const now = Date.now();
    const full = calls.map((c) => ({ ...c, id: newId("c") }));
    push({ kind: "tools", id: mid, calls: full.map((c) => ({ id: c.id, via: c.via, fn: c.fn, title: c.title, args: c.args, result: c.result, status: "running", startedAt: now, node: c.node })) });
    const setCall = (id: string, p: Partial<ToolCall>) => patch(mid, (m) => (m.kind === "tools" ? { ...m, calls: m.calls.map((x) => (x.id === id ? { ...x, ...p } : x)) } : m));
    await Promise.all(
      full.map(async (c) => {
        if (c.progressive) {
          const ticks = 20;
          for (let i = 1; i <= ticks; i++) {
            await sleep(c.ms / ticks);
            setCall(c.id, { progress: i / ticks });
            c.onTick?.(i / ticks);
          }
        } else await sleep(c.ms);
        c.onDone?.();
        setCall(c.id, { status: "done", endedAt: Date.now() });
      }),
    );
    await sleep(200);
  };

  const waitApproval = (mid: string) =>
    new Promise<string>((res, rej) => {
      deps.approvals[mid] = (a) => (alive() ? res(a) : rej(new Cancelled()));
    });

  const waitFor = async (ok: () => boolean) => {
    while (!ok()) await sleep(300);
  };

  const getProject = () => {
    const p = deps.getProject(pid);
    if (!p) throw new Cancelled(); // project was deleted or reset
    return p;
  };
  const getChat = () => getProject().chats.find((c) => c.id === cid);

  return {
    pid,
    cid,
    alive,
    guard,
    sleep,
    upd,
    push,
    patch,
    upsertMsg,
    status,
    focus,
    addNode,
    setNode,
    upsertNode,
    action,
    say,
    think,
    tools,
    waitApproval,
    waitFor,
    getProject,
    getChat,
    /** Nodes this request has added so far. */
    placed: () => placed,
  };
}

export type Runner = ReturnType<typeof createRunner>;
