import type { RelayPart, RelayUIMessage } from "./ui";

/** Record the user's answer to a post approval, the way the AI SDK expects it on the next run. */
export function withApproval(m: RelayUIMessage, approvalId: string, approved: boolean, reason?: string): RelayUIMessage {
  return {
    ...m,
    parts: m.parts.map((p) =>
      "approval" in p && p.state === "approval-requested" && p.approval?.id === approvalId ? ({ ...p, state: "approval-responded", approval: { ...p.approval, approved, reason } } as RelayPart) : p,
    ),
  };
}

/** Replace a browser tool's pending call with its result, so the next run carries it. */
export function withToolOutput(m: RelayUIMessage, toolCallId: string, output: unknown): RelayUIMessage {
  return {
    ...m,
    parts: m.parts.map((p) => ("toolCallId" in p && p.toolCallId === toolCallId && p.state === "input-available" ? ({ ...p, state: "output-available", output } as RelayPart) : p)),
  };
}

/** Approvals in a message still waiting for the user. */
export const pendingApprovals = (m: RelayUIMessage) =>
  m.parts.flatMap((p) => ("approval" in p && p.state === "approval-requested" && p.approval && !p.approval.isAutomatic ? [{ approvalId: p.approval.id, toolCallId: p.toolCallId }] : []));

/** "plan my week, then write captions for it" → "Plan my week, then write captio…" */
export function titleFrom(text: string, max = 34) {
  const t = text.replace(/\s+/g, " ").trim();
  const s = t.length > max ? `${t.slice(0, max - 2).trim()}…` : t;
  return s.charAt(0).toUpperCase() + s.slice(1);
}
