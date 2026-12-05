import type { BrandProfile, ProjectContext } from "@/lib/agent/schemas";
import type { BrowserToolName } from "@/lib/agent/tools/browser";
import type { RelayUIMessage } from "@/lib/agent/ui-types";
import { streamAgent } from "@/lib/client/agent-transport";
import { project, withApproval, withToolOutput, type Clock, type ToolOutput } from "@/lib/client/view";
import { Cancelled } from "./runner";
import { BROWSER_TOOL_HANDLERS } from "@/lib/demo/actions";
import { newId, titleFrom } from "./ids";
import type { Runner } from "./runner";

/**
 * One user request handled by the real agent:
 *   stream a run → draw every chunk → if the model called browser tools, carry them out here,
 *   attach their results and run again → until the model answers without needing the browser.
 *
 * The conversation the model sees lives in `chat.ui` (AI SDK UI messages) and is saved with the chat;
 * what the chat shows is projected from it (lib/client/view.ts).
 */

/** Model → browser → model round trips per request. Each round is one server call. */
const MAX_ROUNDS = 4;

const BROWSER_STEP: Record<BrowserToolName, string> = {
  request_connection: "Asking you to link an account",
  make_video: "Making the video (demo)",
  critique_video: "Reviewing your video (demo)",
  get_insights: "Reading your insights (demo)",
};

export type TurnDeps = {
  /**
   * The conversation so far, including the new user message. The turn owns it from here and writes
   * each new version to the store (reading it back from React state could be one render stale).
   */
  history: RelayUIMessage[];
  signal: AbortSignal;
  /** Read fresh each round: a connect or a site read can change it mid-turn. */
  context: () => ProjectContext;
  setProfile: (p: BrandProfile) => void;
  /** File a finished tool's result in the project (calendar, copy library, research). Called once per call. */
  onToolOutput: (o: ToolOutput) => void;
  /** The user's words, for the answer node's title. */
  text: string;
};

export async function runAgentTurn(r: Runner, deps: TurnDeps) {
  const trace = startTrace(r);
  let wroteText = false;
  let history = deps.history;
  const filed = new Set<string>();
  const save = (next: RelayUIMessage[]) => {
    history = next;
    r.upd((c) => ({ ...c, ui: next }));
  };

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const clock: Clock = new Map();
      let message: RelayUIMessage | null = null;
      r.status(round === 0 ? "Thinking…" : "Carrying on…");
      // After a browser tool's result or an approval answer, the run continues the same assistant message.
      const last = history.at(-1);
      const resume = last?.role === "assistant" ? last : undefined;
      const base = resume ? history.slice(0, -1) : history;

      try {
        for await (const m of streamAgent({ chatId: r.cid, messages: history, project: deps.context(), signal: deps.signal, resume })) {
          r.guard();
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
        // Keep whatever arrived, even if the run was stopped or failed half way.
        if (message) save([...base, message]);
      }

      if (!message) break;
      const id = message.id;
      const { browserCalls, approvals } = project(message, clock);
      if (!browserCalls.length && !approvals.length) break;

      for (const call of browserCalls) {
        trace.step(BROWSER_STEP[call.name]);
        const output = await BROWSER_TOOL_HANDLERS[call.name](r, call.input);
        r.guard();
        save(history.map((m) => (m.id === id ? withToolOutput(m, call.toolCallId, output) : m)));
      }

      for (const a of approvals) {
        r.status("Waiting for your go-ahead");
        trace.step("Waiting for your approval");
        const answer = await untilAborted(r.waitApproval(a.approvalId), deps.signal);
        r.guard();
        const approved = answer === "approve";
        save(history.map((m) => (m.id === id ? withApproval(m, a.approvalId, approved, approved ? undefined : "The user chose not to post this.") : m)));
        // Redraw the card right away (posting / declined) instead of waiting for the next stream.
        const updated = history.find((m) => m.id === id);
        if (updated) project(updated, clock).msgs.forEach(r.upsertMsg);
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
function startTrace(r: Runner) {
  const id = newId("th");
  const steps: string[] = ["Reading your request"];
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
