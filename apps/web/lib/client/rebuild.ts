import type { RelayUIMessage } from "@relay/shared/ui";
import { titleFrom } from "@relay/shared/messages";
import type { CanvasNode, Msg } from "@/lib/types";
import { project } from "./view";

export const BASE_NODES: CanvasNode[] = [
  { id: "agent", kind: "agent" },
  { id: "site", kind: "site" },
];

const NOTE = /\n\n\[Attached (video|picture|file) "([^"]*)"([^\]]*)\]$/;

/** What the user typed, and what they attached, from the note an attachment adds for the agent. */
function said(m: RelayUIMessage): { text: string; attachment?: Extract<Msg, { kind: "user" }>["attachment"] } {
  const full = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  const note = full.match(NOTE);
  if (!note) return { text: full };
  const [, kind, name, rest] = note;
  const text = full.slice(0, note.index);
  if (kind === "picture") {
    const imageUrl = rest.match(/imageUrl: (https:\/\/[^\s,)]+)/)?.[1];
    return { text, ...(imageUrl ? { attachment: { name, size: "", duration: "", imageUrl } } : {}) };
  }
  if (kind === "file") return { text, attachment: { name, size: rest.match(/^ \(([^,)]*)/)?.[1] ?? "", duration: "", file: true } };
  const [duration = "", size = ""] = rest.match(/^ \(([^,)]*), ([^,)]*)/)?.slice(1) ?? [];
  return { text, attachment: { name, size, duration } };
}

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
      const { text, attachment } = said(m);
      request = text;
      messages.push({ kind: "user", id: m.id, text, ...(attachment ? { attachment } : {}) });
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
      nodes.push({ id: `answer-${m.id}`, kind: "action", parent: last ?? "agent", action: "answer", title: request ? titleFrom(request, 38) : "Message from Relay", status: "done", detail: request ? "Answered" : "Sent while you were away" });
    }
    // A later message with no request before it (one Relay sent on its own) isn't an answer to the last one.
    request = "";
  }
  return { messages, nodes };
}
