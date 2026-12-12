import type { BrandProfile, NichePattern, NichePost, PlanItem } from "./schemas";
import type { RelayUIMessage } from "./ui";

/**
 * What the API returns about the signed-in user's workspace: projects, chats and runs. The browser
 * keeps no copy of its own; this is the source of truth.
 */

export type Platform = PlanItem["platform"];

export type Me = { user: { id: string; username: string; role: "owner" | "judge" }; workspace: { id: string; timezone: string } };

export type CopyItem = { id: string; text: string; batch: string; createdAt: number; pinned?: boolean };
export type ResearchState = { posts: NichePost[]; patterns: NichePattern[]; hashtags: string[]; at: number; query?: string };
/** What the Studio panel edits. Tools file their results here too, even with no browser open. */
export type StudioState = { calendar?: PlanItem[]; library?: CopyItem[]; research?: ResearchState };

export type ThreadSummary = {
  id: string;
  title: string;
  startedBy: "user" | "agent";
  createdAt: string;
  updatedAt: string;
  /** Something happened in this chat since the user last opened it. */
  unread: boolean;
  /** Set when the agent started this chat on its own. */
  suggestion?: SuggestionInfo;
  /** The run working in this chat right now, if any. */
  runId?: string;
};

export type ProjectView = {
  id: string;
  name: string;
  url: string;
  tagline: string;
  color: string;
  profile?: BrandProfile;
  goals?: { aims: string[]; perWeek: number };
  /** Platforms with an account linked to this project. */
  connected: Platform[];
  studio: StudioState;
  /** Newest first. */
  threads: ThreadSummary[];
};

export type ThreadView = { thread: ThreadSummary; projectId: string; messages: RelayUIMessage[] };

/** What POST /api/agent continues a chat with: a new message, or the answer the last run waited for. */
export type AgentInput =
  | { threadId: string; message: { text: string } }
  | { threadId: string; approval: { approvalId: string; approved: boolean; reason?: string } }
  | { threadId: string; toolResult: { toolCallId: string; output: unknown } };

/**
 * The first event of every run stream (before the AI SDK's own chunks): which run it is and the
 * assistant message it continues, if any, so a reconnecting browser can rebuild it.
 */
export type RunHeader = { type: "relay-run"; runId: string; threadId: string; base: RelayUIMessage | null };

/** Why the agent started a chat on its own: the signal it acted on. */
export type SuggestionInfo = {
  id: string;
  kind: string;
  /** What happened, in a sentence. */
  summary: string;
  /** Made by a demo control, with made-up numbers. */
  example: boolean;
  status: "preparing" | "sent" | "done" | "dismissed" | "failed";
};

/** What the server tells an open app, live (GET /api/events). */
export type WorkspaceEvent =
  | { type: "thread"; projectId: string; threadId: string; title: string; startedBy: "user" | "agent" }
  | { type: "calendar"; projectId: string };
