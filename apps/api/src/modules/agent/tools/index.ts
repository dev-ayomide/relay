import type { InferUITools } from "ai";
import type { RelayUITools, RetiredTools } from "@relay/shared/ui";
import { BROWSER_TOOLS } from "@relay/shared/browser-tools";
import type { ToolContext } from "./context";
import type { ToolName } from "../phases";
import { planCalendar } from "./create";
import { draftContent, writeBrief } from "./content";
import { readSource, research } from "./research";
import { publish } from "./publish";
import { makeMedia } from "./media";
import { findAssets } from "./assets";
import { reviewContent } from "./review";
import { getPerformance } from "./performance";
import { reply, sendReply } from "./reply";
import { tracked, type RunRecorder } from "./track";
import { forget, recall, remember } from "./memory";
import { followUp, suggest, watchTool } from "./follow";

/** Every tool the agent can call. Server tools are built per run (they need the stream and the run). */
export function createTools(ctx: ToolContext, rec?: RunRecorder) {
  let n = rec?.stepsBefore ?? 0;
  const t = <T extends Parameters<typeof tracked>[2]>(name: string, tool: T) => (rec ? tracked(rec, name, tool, () => ++n) : tool);
  return {
    read_source: t("read_source", readSource(ctx)),
    research: t("research", research(ctx)),
    plan_calendar: t("plan_calendar", planCalendar(ctx)),
    write_brief: t("write_brief", writeBrief(ctx)),
    draft_content: t("draft_content", draftContent(ctx)),
    // Assets save themselves; the search result isn't work worth keeping.
    find_assets: findAssets(ctx),
    make_media: t("make_media", makeMedia(ctx)),
    review_content: t("review_content", reviewContent(ctx)),
    publish: t("publish", publish(ctx)),
    get_performance: t("get_performance", getPerformance(ctx)),
    reply: t("reply", reply(ctx)),
    send_reply: t("send_reply", sendReply(ctx)),
    // Memory tools write their own trail (memory_event), not artifacts.
    recall: recall(ctx),
    remember: remember(ctx),
    forget: forget(ctx),
    // Acting later: what they set up is its own record (a signal, a job, a watch).
    suggest: suggest(ctx),
    follow_up: followUp(ctx),
    watch: watchTool(ctx),
    ...BROWSER_TOOLS,
  };
}
export type RelayTools = ReturnType<typeof createTools>;

/** Compile-time check: the real tools match the contract the web app draws from (@relay/shared/ui). */
type Matches<Actual extends Contract, Contract> = Actual;
export type CheckedTools = Matches<InferUITools<RelayTools>, Omit<RelayUITools, RetiredTools>>;

/** Compile-time check: every tool belongs to a group in phases.ts, so none is hidden from every run by mistake. */
export type GroupedTools = Matches<keyof RelayTools, ToolName>;
