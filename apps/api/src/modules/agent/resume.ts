import type { RelayUIMessage } from "@relay/shared/ui";

type Part = RelayUIMessage["parts"][number];

/** A tool step that finished, or was answered and is ready to run: kept when a run resumes. */
const SETTLED = new Set(["output-available", "output-error", "output-denied", "approval-responded"]);

const isTool = (p: Part) => p.type.startsWith("tool-") || p.type === "dynamic-tool";

/**
 * What a run cut off by a restart had finished, so it can carry on from there: every settled tool
 * step and finished text, up to the first step still going. That step, and anything half-written,
 * is dropped and done again. Returns null when nothing finished.
 */
export function settledPart(m: RelayUIMessage): RelayUIMessage | null {
  const kept: Part[] = [];
  for (const p of m.parts) {
    if (isTool(p) && !SETTLED.has((p as { state?: string }).state ?? "")) break;
    if ((p.type === "text" || p.type === "reasoning") && (p as { state?: string }).state === "streaming") continue;
    kept.push(p);
  }
  while (kept.length && kept.at(-1)!.type === "step-start") kept.pop();
  return kept.length ? { ...m, parts: kept } : null;
}

/** Tools that act on an outside account: if one was cut off mid-way, it may or may not have happened. */
export const UNSAFE_TO_REPEAT = new Set(["publish", "send_reply"]);
