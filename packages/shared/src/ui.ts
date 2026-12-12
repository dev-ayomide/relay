import type { UIMessage } from "ai";
import type { InsightPlatform, InsightsOutput } from "./insights";
import type { ReplyOutput, ReplyPlatform, SendReplyOutput } from "./replies";
import type { CalendarEdit, PostMatch } from "./calendar";
import type { Asset, Brief, SourceDoc, BrandProfile, CheckedDraft, ContentFormat, MediaSet, NichePattern, NichePost, NodePart, PlanItem, RenderedVideo, Review, Source } from "./schemas";

type Platform = PlanItem["platform"];

/**
 * The contract between the agent (API) and the chat (web): what each tool is called with and what it
 * returns. The API checks its real tools against this at compile time (modules/agent/tools/index.ts),
 * so a tool can't change shape without the cards that draw it failing to compile.
 */
export type RelayUITools = {
  read_source: {
    input: { url?: string; text?: string; name?: string; site?: boolean };
    output: ReadSourceOutput;
  };
  /** Replaced by `read_source`; kept so chats saved before the change still draw. */
  read_site: { input: { url: string }; output: { summary: string; profile: BrandProfile } };
  research: { input: ResearchInput; output: ResearchOutput };
  /** Replaced by `research`; kept so chats saved before the change still draw. */
  scout_niche: { input: { hashtags?: string[] }; output: { summary: string; hashtags: string[]; patterns: NichePattern[]; posts: NichePost[]; note?: string } };
  plan_calendar: {
    input: {
      action: "week" | "add" | "change" | "remove";
      target?: PostMatch;
      post?: Partial<Pick<PlanItem, "day" | "time" | "platform" | "format" | "title">>;
      posts?: number;
      platforms?: Platform[];
      notes?: string;
    };
    /** The calendar after the change; `edit` is set when one post changed (apply it, don't replace). */
    output: { summary: string; items: PlanItem[]; edit?: CalendarEdit };
  };
  /** Replaced by `plan_calendar`; kept so chats saved before the change still draw. */
  plan_week: { input: { posts?: number; platforms?: Platform[]; notes?: string }; output: { summary: string; items: PlanItem[] } };
  write_brief: { input: BriefInput; output: { summary: string; id: string; brief: Brief } };
  draft_content: { input: Omit<BriefInput, "topic"> & { brief?: string; topic?: string }; output: DraftOutput };
  /** Replaced by `draft_content`; kept so chats saved before the change still draw. */
  write_copy: {
    input: { kind: "hooks" | "captions" | "hashtags" | "scripts"; count?: number; platform?: Platform; topic?: string };
    output: { summary: string; title: string; items: string[] };
  };
  find_assets: { input: { query?: string; site?: boolean; limit?: number }; output: { summary: string; assets: Asset[]; note?: string } };
  make_media: {
    input: { format?: "video" | "carousel" | "image"; draft?: string; angle?: number; idea?: string; seconds?: number; asset?: string };
    output: MakeMediaOutput;
  };
  /** Replaced by `make_media`; kept so chats saved before the change still draw. */
  make_video: { input: { idea: string; seconds?: number }; output: RenderedVideo & { summary: string } };
  review_content: {
    input: { jobId?: string; videoUrl?: string; fileId?: string; name?: string; subject?: string; draft?: string; angle?: number; text?: string; platform?: Platform; format?: "video" | "carousel" | "post" };
    output: Review & { summary: string };
  };
  /** Replaced by `review_content`; kept so chats saved before the change still draw. */
  critique_video: { input: { jobId?: string; videoUrl?: string; fileId?: string; name?: string; subject: string }; output: Review };
  publish: {
    input: { platform: InsightPlatform; jobId?: string; caption: string; visibility?: "private" | "public"; at?: string; planItemId?: string };
    output: { summary: string; platform: InsightPlatform; status: "published" | "draft" | "processing" | "scheduled"; id: string; url?: string; where?: string; /** ISO time, when scheduled. */ at?: string };
  };
  get_performance: { input: { handle?: string; platforms?: InsightPlatform[] }; output: InsightsOutput };
  /** Replaced by `get_performance`; kept so chats saved before the change still draw. */
  get_insights: { input: { handle?: string; platforms?: InsightPlatform[] }; output: InsightsOutput };
  reply: { input: { platforms?: ReplyPlatform[]; post?: string }; output: ReplyOutput };
  send_reply: { input: { platform: ReplyPlatform; replies: { commentId: string; text: string }[] }; output: SendReplyOutput };
  request_connection: { input: { reason: string }; output: { connected: string[] } };
  recall: { input: { query?: string; id?: string; past?: boolean; types?: string[] }; output: RecallOutput };
  remember: {
    input: { facts: { text: string; kind: "preference" | "fact" | "constraint" | "entity"; replaces?: string }[] };
    output: { summary: string; saved: { id: string; text: string }[]; refused?: string[]; note?: string };
  };
  forget: { input: { id: string }; output: { summary: string; forgotten: boolean; text?: string; note?: string } };
  suggest: {
    input: { title: string; why: string; when?: "today" | "this_week" | "whenever" };
    /** queued: in the inbox now; waiting: today's suggestions are used, it goes tomorrow; dropped: the judge turned it down. */
    output: { summary: string; status: "queued" | "waiting" | "dropped"; note?: string };
  };
  follow_up: {
    input: { action?: "set" | "list" | "cancel"; note?: string; at?: string; id?: string };
    output: { summary: string; id?: string; at?: string; pending: FollowUp[] };
  };
  watch: {
    input: { action: "start" | "stop" | "list"; kind?: "account" | "topic"; value?: string };
    output: { summary: string; watching: Watched[]; note?: string };
  };
};

/** A reminder the agent set for itself. `at` is ISO; `when` is it in the user's time zone. */
export type FollowUp = { id: string; note: string; at: string; when: string };
/** A TikTok account (handle, no @) or topic checked once a day. */
export type Watched = { kind: "account" | "topic"; platform: string; value: string };

/** The brand profile, for the product's own site; or what an article, changelog, file or pasted text says. */
export type ReadSourceOutput = { summary: string; kind: "site"; profile: BrandProfile } | { summary: string; kind: "source"; source: SourceDoc };

/** Tools the agent no longer has, kept in the contract only for old saved messages. */
export type RetiredTools = "scout_niche" | "write_copy" | "make_video" | "plan_week" | "critique_video" | "get_insights" | "read_site";

/** A video (its MP4 finishes in the browser) or a finished carousel or image. `jobId` is what publish and review take. */
export type MakeMediaOutput = (RenderedVideo & { kind: "video"; summary: string }) | (MediaSet & { summary: string; jobId: string });

type BriefInput = { topic: string; platform?: Platform; format?: ContentFormat; notes?: string };

/** Three angles on one brief, checked and read by a critic; `chosen` is the one Relay recommends, for `why`. */
export type DraftOutput = { summary: string; id: string; briefId?: string; brief: Brief; angles: CheckedDraft[]; chosen: number; why: string; rounds: number };

export type ResearchInput = { about: "topic" | "account" | "post"; query: string; platforms?: Source[]; hashtags?: string[]; detail?: "short" | "full" };

/** What each platform managed: how many posts it returned, or why it couldn't help. */
export type SourceStatus = { platform: Source; found: number; ranked?: "account" | "followers" | "mixed"; cached?: string; error?: string };

export type ResearchOutput = {
  summary: string;
  about: ResearchInput["about"];
  query: string;
  sources: SourceStatus[];
  patterns: NichePattern[];
  posts: NichePost[];
  /** Hashtags searched on TikTok, if any. */
  hashtags: string[];
  note?: string;
};

/**
 * What `recall` returns: matches with where they came from, and, when one is past work, that work in
 * full (`body` is what the tool that made it returned, so the chat can draw the same card).
 */
export type RecallOutput = {
  summary: string;
  found: { id: string; kind: string; text: string; source: string; date: string; replaced?: boolean }[];
  detail?: { id: string; type: string; title: string; date: string; body: unknown };
  note?: string;
};

/** One chat message: text, a typed part per tool call, and `data-node` parts that draw the canvas. */
export type RelayUIMessage = UIMessage<never, { node: NodePart }, RelayUITools>;
export type RelayPart = RelayUIMessage["parts"][number];
