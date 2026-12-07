import type { BrandProfile } from "@relay/shared/schemas";
import type { BrowserToolName } from "@relay/shared/browser-tools";
import type { RelayUIMessage } from "@relay/shared/ui";
import { streamRun, type RunSource } from "@/lib/client/agent-transport";
import { project, withApproval, type Clock, type ToolOutput } from "@/lib/client/view";
import { Cancelled } from "./runner";
import { BROWSER_TOOL_HANDLERS } from "@/lib/demo/actions";
import { newId, titleFrom } from "./ids";
import type { Runner } from "./runner";

/**
 * One user request handled by the real agent. The run itself lives on the server; this follows it:
 *   follow a run → draw every chunk → if the model called browser tools or asked for approval,
 *   handle them here and start the next run with the answer → until it needs nothing from the browser.
 *
 * `chat.ui` mirrors the conversation as the server has it, and what the chat shows is projected from
 * it (lib/client/view.ts). Leaving (the signal) stops following, never the run: only Stop does that.
 */

/** Model → browser → model round trips per request. Each round is one run on the server. */
const MAX_ROUNDS = 4;

const BROWSER_STEP: Record<BrowserToolName, string> = {
  request_connection: "Asking you to link an account",
};

export type TurnDeps = {
  threadId: string;
  /** Where the first round comes from: a new request, or a run already going. */
  source: RunSource;
  /** The conversation so far, as shown. The turn writes each new version to the store. */
  history: RelayUIMessage[];
  signal: AbortSignal;
  /** The run being followed, so Stop can reach it. */
  onRun: (runId: string | undefined) => void;
  setProfile: (p: BrandProfile) => void;
  /** File a finished tool's result in the project (calendar, copy library, research). Called once per call. */
  onToolOutput: (o: ToolOutput) => void;
  /** The user's words, for the answer node's title. */
  text: string;
};

export async function runAgentTurn(r: Runner, deps: TurnDeps) {
  const trace = startTrace(r, deps.source);
  let wroteText = false;
  let history = deps.history;
  const filed = new Set<string>();
  const save = (m: RelayUIMessage) => {
    history = history.some((x) => x.id === m.id) ? history.map((x) => (x.id === m.id ? m : x)) : [...history, m];
    r.upd((c) => ({ ...c, ui: history }));
  };

  let source: RunSource | null = deps.source;
  try {
    for (let round = 0; round < MAX_ROUNDS && source; round++) {
      const clock: Clock = new Map();
      let message: RelayUIMessage | null = null;
      r.status(round === 0 ? "Thinking…" : "Carrying on…");

      try {
        for await (const ev of streamRun(source, deps.signal)) {
          r.guard();
          if (ev.kind === "header") {
            deps.onRun(ev.header.runId);
            continue;
          }
          const m = ev.message;
          message = m;
          const v = project(m, clock);
          v.msgs.forEach(r.upsertMsg);
          v.nodes.forEach(r.upsertNode);
          if (v.activity) {
            r.status(v.activity);
            trace.step(v.activity);
          }
          if (v.profile) deps.setProfile(v.profile);
          for (const o of v.outputs) {
            if (filed.has(o.toolCallId)) continue;
            filed.add(o.toolCallId);
            deps.onToolOutput(o);
          }
          wroteText ||= v.hasText;
        }
      } finally {
        deps.onRun(undefined);
        // Keep whatever arrived, even if following stopped half way.
        if (message) save(message);
      }

      source = null;
      if (!message) break;
      const { browserCalls, approvals } = project(message, clock);

      const call = browserCalls[0];
      if (call) {
        trace.step(BROWSER_STEP[call.name]);
        const output = await BROWSER_TOOL_HANDLERS[call.name](r, call.input);
        r.guard();
        source = { input: { threadId: deps.threadId, toolResult: { toolCallId: call.toolCallId, output } } };
        continue;
      }

      const a = approvals[0];
      if (a) {
        r.status("Waiting for your go-ahead");
        trace.step("Waiting for your approval");
        const answer = await untilAborted(r.waitApproval(a.approvalId), deps.signal);
        r.guard();
        const approved = answer === "approve";
        // Redraw the card right away (posting / declined) instead of waiting for the next run.
        const answered = withApproval(message, a.approvalId, approved);
        save(answered);
        project(answered, clock).msgs.forEach(r.upsertMsg);
        source = { input: { threadId: deps.threadId, approval: { approvalId: a.approvalId, approved } } };
      }
    }
  } finally {
    trace.end();
  }

  // A plain answer still gets a node, so every request leaves a mark on the canvas.
  if (r.placed() === 0 && wroteText) {
    const a = r.action("answer", titleFrom(deps.text, 38), "Answered");
    a.done("Answered");
  }
}

/** Reject with Cancelled if the request is stopped while waiting on the user. */
function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new Cancelled());
  return new Promise<T>((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Cancelled()), { once: true });
    p.then(resolve, reject);
  });
}

/**
 * The "what I'm doing" trace above the reply. Steps come only from real events (tools starting,
 * the reply being written), never from scripted text.
 */
function startTrace(r: Runner, source: RunSource) {
  const id = newId("th");
  const steps: string[] = ["runId" in source ? "Picking up where Relay is" : "Reading your request"];
  r.push({ kind: "thinking", id, steps: [...steps], done: false, startedAt: Date.now() });
  return {
    step(s: string) {
      if (steps.at(-1) === s || steps.includes(s)) return;
      steps.push(s);
      r.patch(id, (m) => (m.kind === "thinking" ? { ...m, steps: [...steps] } : m));
    },
    end() {
      r.patch(id, (m) => (m.kind === "thinking" && !m.done ? { ...m, done: true, endedAt: Date.now() } : m));
    },
  };
}
