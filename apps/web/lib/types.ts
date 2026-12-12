import type { SuggestionInfo } from "@relay/shared/workspace";
import type { ReplyOutput, ReplyPlatform, SendReplyOutput } from "@relay/shared/replies";
import type { InsightsOutput } from "@relay/shared/insights";
import type { Platform, ToolId } from "@/components/icons/brands";
import type { AgentRun } from "@/components/vendor/aicss/agent-runs/AgentRuns";
import type { Asset, Brief, SourceDoc, BrandProfile, MediaSet, NichePattern, NichePost, NodePart, PlanItem, RenderedVideo, Review } from "@relay/shared/schemas";
import type { DraftOutput, RelayUIMessage, SourceStatus } from "@relay/shared/ui";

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
  | { kind: "user"; id: string; text: string; attachment?: { name: string; size: string; duration: string; imageUrl?: string; file?: boolean } }
  | { kind: "text"; id: string; text: string }
  /** `library`: these lines were also saved to the project's Hooks. */
  | { kind: "list"; id: string; title: string; items: string[]; library?: boolean }
  | { kind: "thinking"; id: string; steps: string[]; done: boolean; startedAt: number; endedAt?: number }
  | { kind: "tools"; id: string; calls: ToolCall[] }
  | { kind: "runs"; id: string; runs: AgentRun[] }
  | { kind: "connect"; id: string; reason?: string }
  /** Real research carries its posts; without them the card shows the sample board. */
  | { kind: "niche"; id: string; posts?: NichePost[]; patterns?: NichePattern[]; sources?: SourceStatus[] }
  | { kind: "plan"; id: string; items?: PlanItem[] }
  | { kind: "error"; id: string; text: string; retryable: boolean }
  /** A carousel or image Relay made (make_media). */
  | { kind: "media"; id: string; set: MediaSet }
  /** What a link, file or pasted text says (read_source). */
  | { kind: "source"; id: string; source: SourceDoc }
  /** Real pictures found for a post (find_assets). */
  | { kind: "assets"; id: string; assets: Asset[]; note?: string }
  /** A video Relay rendered (make_media). */
  | { kind: "render"; id: string; video: RenderedVideo }
  /** What a post is for (write_brief). */
  | { kind: "brief"; id: string; brief: Brief }
  /** Three checked angles on a brief, one picked (draft_content). */
  | { kind: "drafts"; id: string; draft: DraftOutput }
  /** A review of a video, slides, a draft or a pasted post (review_content). */
  | { kind: "review"; id: string; review: Review }
  /** How posts are really doing (get_insights). */
  | { kind: "insights"; id: string; insights: InsightsOutput }
  /** A real post: asks for approval, then shows the outcome. */
  | {
      kind: "publish";
      id: string;
      toolCallId: string;
      input: { platform: "facebook" | "instagram" | "tiktok"; caption: string; visibility?: "private" | "public"; jobId?: string; /** ISO time, to post later. */ at?: string; planItemId?: string };
      state: "checking" | "asking" | "posting" | "done" | "failed" | "declined";
      approvalId?: string;
      /** Why it wasn't posted, when the server's policy refused it. */
      reason?: string;
      /** The user answered "Don't post". */
      byUser?: boolean;
      result?: { status: "published" | "draft" | "processing" | "scheduled"; id: string; url?: string; where?: string; at?: string };
    }
  /** Comments worth answering, each with a drafted reply (reply). */
  | { kind: "replies"; id: string; replies: ReplyOutput }
  /** Answers to comments: asks for approval, then shows what went out (send_reply). */
  | {
      kind: "send_reply";
      id: string;
      toolCallId: string;
      input: { platform: ReplyPlatform; replies: { commentId: string; text: string }[] };
      state: "checking" | "asking" | "posting" | "done" | "failed" | "declined";
      approvalId?: string;
      reason?: string;
      byUser?: boolean;
      result?: SendReplyOutput;
    }
  | { kind: "video"; id: string }
  | { kind: "approval"; id: string; answered?: string }
  | { kind: "critique"; id: string }
  | { kind: "posted"; id: string };

/** What the agent did — the only things that appear on the canvas. */
export type ActionKind = NodePart["action"];
export type NodeStatus = "running" | "waiting" | "done" | "error";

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
  /** Small preview of real results (covers, plan slots, hooks). */
  data?: NodePart["data"];
};

export type { CopyItem, ResearchState as Research } from "@relay/shared/workspace";
import type { CopyItem, ResearchState as Research } from "@relay/shared/workspace";
export type StudioTab = "calendar" | "copy" | "research" | "memory";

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
  /** The conversation as the agent sees it (AI SDK UI messages). `messages` is what the chat shows. */
  ui?: RelayUIMessage[];
  /** False until the chat's messages have been fetched from the server. */
  loaded?: boolean;
  /** A run working in this chat on the server, when the chat was listed. */
  runId?: string;
  startedBy?: "user" | "agent";
  /** Something happened here since the user last looked. */
  unread?: boolean;
  /** Set when the agent started this chat on its own. */
  suggestion?: SuggestionInfo;
};

export type Project = {
  id: string;
  name: string;
  url: string;
  tagline: string;
  color: string;
  connected: Platform[];
  /** What Relay learned from the site. Sent with every agent request. */
  profile?: BrandProfile;
  /** What the user said a good month looks like (onboarding): goals and posts per week. */
  goals?: { aims: string[]; perWeek: number };
  /** The editable content calendar: filled by plan_calendar, edited in the Studio panel. */
  calendar?: PlanItem[];
  /** Every hook, caption and script Relay wrote, kept for reuse. */
  library?: CopyItem[];
  /** The latest niche research. */
  research?: Research;
  chats: Chat[];
  activeChat: string;
};
