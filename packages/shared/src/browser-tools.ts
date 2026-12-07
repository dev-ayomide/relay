import { tool } from "ai";
import { z } from "zod";

/**
 * Tools the browser carries out. They have no `execute`, so when the model calls one the run ends
 * and the browser handles it: it shows the matching card, waits for the user where needed (connect,
 * approve) and sends back a short result, and the agent continues.
 *
 * Everything else (research, video, review, posting, insights) is a real server tool.
 */
/** What the browser may send back for each tool. The server checks the answer against it. */
export const BROWSER_TOOL_OUTPUTS = {
  request_connection: z.object({ connected: z.array(z.string().max(20)).max(5) }),
};

export const BROWSER_TOOLS = {
  request_connection: tool({
    description: "Show the account-linking card. Use when the user asks to link accounts, or when publish was refused because no account is linked.",
    inputSchema: z.object({ reason: z.string().max(200).describe("One line on why, shown to the user") }),
    outputSchema: BROWSER_TOOL_OUTPUTS.request_connection,
  }),
};

export type BrowserToolName = keyof typeof BROWSER_TOOLS;
export const BROWSER_TOOL_NAMES = Object.keys(BROWSER_TOOLS) as BrowserToolName[];
