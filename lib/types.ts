import type { Platform, ToolId } from "@/components/icons/brands";
import type { AgentRun } from "@/components/vendor/aicss/agent-runs/AgentRuns";

export type CallStatus = "running" | "done" | "error";

export type ToolCall = {
  id: string;
  /** What the call talks to — drives its icon. */
  via: ToolId | Platform | "site" | "core";
  /** Function-style name, e.g. scrape_profile */
  fn: string;
  /** Human title, e.g. "Reading @pomo.club's top posts" */
  title: string;
  args: Record<string, string | number>;
  result?: string;
  status: CallStatus;
  startedAt: number;
  endedAt?: number;
  /** 0..1 for long-running calls (renders) */
  progress?: number;
  /** Canvas node this call belongs to */
  node?: string;
};

export type Msg =
  | { kind: "user"; id: string; text: string; attachment?: { name: string; size: string; duration: string } }
  | { kind: "text"; id: string; text: string }
  | { kind: "list"; id: string; title: string; items: string[] }
  | { kind: "thinking"; id: string; steps: string[]; done: boolean; startedAt: number; endedAt?: number }
  | { kind: "tools"; id: string; calls: ToolCall[] }
  | { kind: "runs"; id: string; runs: AgentRun[] }
  | { kind: "connect"; id: string; reason?: string }
  | { kind: "niche"; id: string }
  | { kind: "plan"; id: string }
  | { kind: "video"; id: string }
  | { kind: "approval"; id: string; answered?: string }
  | { kind: "critique"; id: string }
  | { kind: "posted"; id: string };

/** What the agent did — the only things that appear on the canvas. */
export type ActionKind = "scout" | "plan" | "create" | "publish" | "critique" | "captions" | "report" | "answer";
export type NodeStatus = "running" | "waiting" | "done";

export type CanvasNode = {
  id: string;
  kind: "agent" | "site" | "action" | "platform";
  /** Node this one grew out of. Edges and layout both come from this. */
  parent?: string;
  action?: ActionKind;
  platform?: Platform;
  title?: string;
  status?: NodeStatus;
  /** One short line: what's happening now, or what came out. */
  detail?: string;
  progress?: number;
};

export type Chat = {
  id: string;
  title: string;
  createdAt: number;
  messages: Msg[];
  nodes: CanvasNode[];
  /** Node the camera should glide to. `n` changes on every request. */
  focus: { id: string; n: number } | null;
  busy: boolean;
  /** Status line under the agent while it works */
  status?: string;
};

export type Project = {
  id: string;
  name: string;
  url: string;
  tagline: string;
  color: string;
  connected: Platform[];
  chats: Chat[];
  activeChat: string;
};
