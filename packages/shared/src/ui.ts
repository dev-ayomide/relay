import type { UIMessage } from "ai";
import type { InsightPlatform, InsightsOutput } from "./insights";
import type { BrandProfile, NichePattern, NichePost, NodePart, PlanItem, RenderedVideo, Review } from "./schemas";

type Platform = PlanItem["platform"];

/**
 * The contract between the agent (API) and the chat (web): what each tool is called with and what it
 * returns. The API checks its real tools against this at compile time (modules/agent/tools/index.ts),
 * so a tool can't change shape without the cards that draw it failing to compile.
 */
export type RelayUITools = {
  read_site: { input: { url: string }; output: { summary: string; profile: BrandProfile } };
  scout_niche: { input: { hashtags?: string[] }; output: { summary: string; hashtags: string[]; patterns: NichePattern[]; posts: NichePost[]; note?: string } };
  plan_week: { input: { posts?: number; platforms?: Platform[]; notes?: string }; output: { summary: string; items: PlanItem[] } };
  write_copy: {
    input: { kind: "hooks" | "captions" | "hashtags" | "scripts"; count?: number; platform?: Platform; topic?: string };
    output: { summary: string; title: string; items: string[] };
  };
  make_video: { input: { idea: string; seconds?: number }; output: RenderedVideo & { summary: string } };
  critique_video: { input: { jobId?: string; videoUrl?: string; fileId?: string; name?: string; subject: string }; output: Review };
  publish: {
    input: { platform: InsightPlatform; jobId?: string; caption: string; visibility?: "private" | "public" };
    output: { summary: string; platform: InsightPlatform; status: "published" | "draft" | "processing"; id: string; url?: string; where?: string };
  };
  get_insights: { input: { handle?: string; platforms?: InsightPlatform[] }; output: InsightsOutput };
  request_connection: { input: { reason: string }; output: { connected: string[] } };
  recall: { input: { query?: string; id?: string; past?: boolean; types?: string[] }; output: RecallOutput };
  remember: {
    input: { facts: { text: string; kind: "preference" | "fact" | "constraint" | "entity"; replaces?: string }[] };
    output: { summary: string; saved: { id: string; text: string }[]; refused?: string[]; note?: string };
  };
  forget: { input: { id: string }; output: { summary: string; forgotten: boolean; text?: string; note?: string } };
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
