import { isStepCount, ToolLoopAgent } from "ai";
import { CALL, modelFor } from "@/ai/models";
import type { ToolContext } from "./tools/context";
import { createTools } from "./tools";
import type { RunRecorder } from "./tools/track";
import { publishApproval } from "./tools/publish";
import { env } from "@/config/env";
import { trimToolResults } from "@/modules/memory/context";

/**
 * Relay's agent for one run. Built per run because its prompt (assembled from memory) and tools depend
 * on the project and on the stream its tools draw on; `rec` records what the tools make.
 *
 * Step budget: each step is one model call (a few seconds on Muse with low effort) plus any tool
 * (niche research can take ~40 s). Eight steps stays well inside Vercel Hobby's 300 s limit.
 */
export function createRelayAgent(ctx: ToolContext, prompt: { system: string; toolRoom: number }, rec?: RunRecorder) {
  return new ToolLoopAgent({
    ...CALL,
    model: modelFor("orchestrate"),
    instructions: prompt.system,
    tools: createTools(ctx, rec),
    stopWhen: isStepCount(8),
    // Tool results get a fixed room in the prompt; once they outgrow it the oldest are cleared to a summary.
    prepareStep: ({ messages }) => {
      const trimmed = trimToolResults(messages, prompt.toolRoom);
      return trimmed ? { messages: trimmed } : undefined;
    },
    // AgentService reports errors; the SDK's default prints the whole request, prompts included.
    onError: () => {},
    // Posting always waits for the person (or is refused by policy before they're asked), and the
    // approval is signed so a browser can't send back a forged "approved".
    toolApproval: { publish: publishApproval(ctx) },
    experimental_toolApprovalSecret: env.approvalSecret,
    // One tool per step keeps the canvas in the order the user asked ("make a video, then post it").
    providerOptions: { openai: { parallelToolCalls: false } },
  });
}
