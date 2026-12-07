import type { InferUITools } from "ai";
import type { RelayUITools } from "@relay/shared/ui";
import { BROWSER_TOOLS } from "@relay/shared/browser-tools";
import type { ToolContext } from "./context";
import { planWeek, writeCopy } from "./create";
import { readSite, scoutNiche } from "./research";
import { publish } from "./publish";
import { critiqueVideo, makeVideo } from "./media";
import { getInsights } from "./insights";

/** Every tool the agent can call. Server tools are built per request (they need the stream). */
export function createTools(ctx: ToolContext) {
  return {
    read_site: readSite(ctx),
    scout_niche: scoutNiche(ctx),
    plan_week: planWeek(ctx),
    write_copy: writeCopy(ctx),
    make_video: makeVideo(ctx),
    critique_video: critiqueVideo(ctx),
    publish: publish(ctx),
    get_insights: getInsights(ctx),
    ...BROWSER_TOOLS,
  };
}
export type RelayTools = ReturnType<typeof createTools>;

/** Compile-time check: the real tools match the contract the web app draws from (@relay/shared/ui). */
type Matches<Actual extends Contract, Contract> = Actual;
export type CheckedTools = Matches<InferUITools<RelayTools>, RelayUITools>;
