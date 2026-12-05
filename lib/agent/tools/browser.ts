import { tool } from "ai";
import { z } from "zod";

/**
 * Tools the browser carries out. They have no `execute`, so when the model calls one the run ends
 * and the browser handles it: it shows the matching card, waits for the user where needed (connect,
 * approve) and sends back a short result, and the agent continues.
 *
 * Only insights are still a scripted demo (the Page needs read_insights); its result says so.
 * Video, review and posting are real server tools (media.ts, publish.ts).
 */
export const BROWSER_TOOLS = {
  request_connection: tool({
    description: "Show the account-linking card. Use when the user asks to link accounts, or when publish was refused because no account is linked.",
    inputSchema: z.object({ reason: z.string().max(200).describe("One line on why, shown to the user") }),
    outputSchema: z.object({ connected: z.array(z.string()) }),
  }),
  get_insights: tool({
    description: "Report how recent posts are performing on the linked accounts.",
    inputSchema: z.object({}),
    outputSchema: z.object({ summary: z.string() }),
  }),
};

export type BrowserToolName = keyof typeof BROWSER_TOOLS;
export const BROWSER_TOOL_NAMES = Object.keys(BROWSER_TOOLS) as BrowserToolName[];
