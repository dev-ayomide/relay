import { tool } from "ai";
import { z } from "zod";

/**
 * Tools the browser carries out. They have no `execute`, so when the model calls one the run ends
 * and the browser handles it: it shows the matching card, waits for the user where needed (connect,
 * approve) and sends back a short result, and the agent continues.
 *
 * Video, critique and insights are still scripted demos in the browser (Phase 4 makes them real);
 * their results say so, and the agent is told to be upfront about it. Posting is real: see publish.ts.
 */
export const BROWSER_TOOLS = {
  request_connection: tool({
    description: "Show the account-linking card. Use when the user asks to link accounts, or when publish was refused because no account is linked.",
    inputSchema: z.object({ reason: z.string().max(200).describe("One line on why, shown to the user") }),
    outputSchema: z.object({ connected: z.array(z.string()) }),
  }),
  make_video: tool({
    description: "Make a short vertical video (script, shots, voiceover, captions) from an idea. Does not post it: call publish after if the user wants it posted.",
    inputSchema: z.object({ idea: z.string().max(300).describe("The hook or idea the video is built on") }),
    outputSchema: z.object({ summary: z.string() }),
  }),
  critique_video: tool({
    description: "Review a video the user attached: hook, pacing, captions, audio, call to action, with timestamped fixes.",
    inputSchema: z.object({}),
    outputSchema: z.object({ summary: z.string() }),
  }),
  get_insights: tool({
    description: "Report how recent posts are performing on the linked accounts.",
    inputSchema: z.object({}),
    outputSchema: z.object({ summary: z.string() }),
  }),
};

export type BrowserToolName = keyof typeof BROWSER_TOOLS;
export const BROWSER_TOOL_NAMES = Object.keys(BROWSER_TOOLS) as BrowserToolName[];
