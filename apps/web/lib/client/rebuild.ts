import type { RelayUIMessage } from "@relay/shared/ui";
import { titleFrom } from "@relay/shared/messages";
import type { CanvasNode, Msg } from "@/lib/types";
import { project } from "./view";

export const BASE_NODES: CanvasNode[] = [
  { id: "agent", kind: "agent" },
  { id: "site", kind: "site" },
];

/** What the user typed, without the note an attachment adds for the agent. */
const said = (m: RelayUIMessage) =>
  m.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("")
    .replace(/\n\n\[Attached video [^\]]*\]$/, "");

/**
 * A saved chat, drawn again: the same messages and canvas the live run drew, rebuilt from the
 * conversation alone. Each request is its own row of nodes off the agent, as when it ran.
 * `live` is the message of a run still going: its nodes keep their state; elsewhere a node left
 * running was cut off and shows as stopped.
 */
export function rebuild(ui: RelayUIMessage[], live?: string): { messages: Msg[]; nodes: CanvasNode[] } {
  const messages: Msg[] = [];
  const nodes: CanvasNode[] = [...BASE_NODES];
  let last: string | null = null;
  let request = "";

  for (const m of ui) {
    if (m.role === "user") {
      request = said(m);
      messages.push({ kind: "user", id: m.id, text: request });
      last = null;
      continue;
    }
    if (m.role !== "assistant") continue;
    const v = project(m, new Map(), 0);
    const cut = m.id !== live;
    messages.push(...v.msgs.map((x): Msg => (cut && x.kind === "tools" ? { ...x, calls: x.calls.map((c) => (c.status === "running" ? { ...c, status: "done", result: "Stopped" } : c)) } : x)));
    for (const p of v.nodes) {
      const stopped = cut && p.status === "running";
      const node: CanvasNode = { id: p.id, kind: "action", parent: last ?? "agent", action: p.action, title: p.title, status: stopped ? "done" : p.status, detail: stopped ? "Stopped" : p.detail, progress: stopped ? undefined : p.progress, data: p.data };
      const i = nodes.findIndex((n) => n.id === p.id);
      if (i >= 0) nodes[i] = { ...node, parent: nodes[i].parent };
      else {
        nodes.push(node);
        last = p.id;
      }
    }
    // A plain answer still left a mark on the canvas when it ran.
    if (!v.nodes.length && v.hasText) {
      nodes.push({ id: `answer-${m.id}`, kind: "action", parent: last ?? "agent", action: "answer", title: titleFrom(request, 38), status: "done", detail: "Answered" });
    }
  }
  return { messages, nodes };
}
