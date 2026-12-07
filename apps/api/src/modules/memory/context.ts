import type { ModelMessage, ToolResultPart } from "ai";
import type { RelayUIMessage } from "@relay/shared/ui";
import { clip, tokens } from "./tokens";

type ToolResultOutput = ToolResultPart["output"];

/** Tool results shorter than this stay as they are: the summary wouldn't be much shorter. */
const SMALL = 300;

type Part = RelayUIMessage["parts"][number];
type ToolPart = Part & { type: `tool-${string}`; toolCallId: string; state: string; output?: unknown };

const isTool = (p: Part): p is ToolPart => p.type.startsWith("tool-") && "toolCallId" in p;

/** One line that says what a tool returned, from its own summary or title when it has one. */
export function summarize(output: unknown, max = 60) {
  if (output && typeof output === "object") {
    const o = output as { summary?: unknown; title?: unknown; caption?: unknown };
    const s = [o.title, o.summary, o.caption].filter((x): x is string => typeof x === "string").join(". ");
    if (s) return clip(s, max);
  }
  return clip(typeof output === "string" ? output : JSON.stringify(output ?? null), max);
}

/**
 * Older tool results are replaced by a short summary and the id of the artifact that holds them in
 * full. The cards in the chat keep the full result; only the model's copy shrinks. `recall` with
 * that id brings it back if the agent needs it.
 */
export function compactMessage(m: RelayUIMessage, saved: Map<string, string>): RelayUIMessage {
  let changed = false;
  const parts = m.parts.map((p) => {
    if (!isTool(p) || p.state !== "output-available") return p;
    if (JSON.stringify(p.output ?? null).length <= SMALL) return p;
    changed = true;
    const id = saved.get(p.toolCallId);
    return { ...p, output: { summary: summarize(p.output), ...(id ? { savedAs: id, note: "Full result saved. Call recall with this id to read it." } : {}) } } as Part;
  });
  return changed ? { ...m, parts } : m;
}

const cost = (m: RelayUIMessage) => tokens(JSON.stringify(m.parts));

/**
 * The newest messages that fit the budget, after compacting older tool results. The last message is
 * always kept whole: it's the request, or the turn being continued after an approval. The window
 * starts at a user message where it can, so the model never sees an answer without its question.
 */
export function recentWindow(messages: RelayUIMessage[], budget: number, saved: Map<string, string>) {
  if (!messages.length) return { kept: [] as RelayUIMessage[], recent: 0, request: 0 };
  const last = messages.at(-1)!;
  const kept: RelayUIMessage[] = [];
  let used = 0;
  for (let i = messages.length - 2; i >= 0; i--) {
    const m = compactMessage(messages[i], saved);
    const t = cost(m);
    if (used + t > budget) break;
    kept.unshift(m);
    used += t;
  }
  while (kept.length && kept[0].role !== "user") used -= cost(kept.shift()!);
  return { kept: [...kept, last], recent: used, request: cost(last) };
}

const resultCost = (o: ToolResultOutput) => tokens(JSON.stringify(o));

/**
 * Keeps this run's tool results inside the room the budget gives them. When they outgrow it, the
 * oldest are cleared to a one-line summary (the artifact and the card still have them). The newest
 * result is never cleared: the model is about to read it.
 */
export function trimToolResults(messages: ModelMessage[], room: number): ModelMessage[] | undefined {
  const results: { mi: number; ci: number; t: number }[] = [];
  messages.forEach((m, mi) => {
    if (m.role !== "tool") return;
    m.content.forEach((c, ci) => {
      if (c.type === "tool-result") results.push({ mi, ci, t: resultCost(c.output) });
    });
  });
  let total = results.reduce((n, r) => n + r.t, 0);
  if (total <= room) return undefined;
  const out = messages.map((m) => (m.role === "tool" ? { ...m, content: [...m.content] } : m));
  for (const r of results.slice(0, -1)) {
    if (total <= room) break;
    const m = out[r.mi] as Extract<ModelMessage, { role: "tool" }>;
    const c = m.content[r.ci] as Extract<(typeof m.content)[number], { type: "tool-result" }>;
    if (c.output.type === "text" && c.output.value.startsWith("[cleared]")) continue;
    const value = c.output.type === "json" ? c.output.value : c.output;
    const output: ToolResultOutput = { type: "text", value: `[cleared] ${summarize(value)}. The card shows the full result.` };
    m.content[r.ci] = { ...c, output };
    total += resultCost(output) - r.t;
  }
  return out;
}

/** The text of a message's text parts. */
export const textOf = (m: Pick<RelayUIMessage, "parts">) =>
  m.parts
    .filter((p): p is Extract<Part, { type: "text" }> => p.type === "text")
    .map((p) => p.text)
    .join("\n");
