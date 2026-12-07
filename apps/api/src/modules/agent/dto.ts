import { z } from "zod";

// ---- Requests ----
const threadId = z.uuid("No such chat.");

/** A new message, or the answer the last run is waiting for (an approval, or a browser tool's result). */
export const runBody = z.union([
  z.object({ threadId, message: z.object({ text: z.string().trim().min(1).max(8_000) }) }),
  z.object({ threadId, approval: z.object({ approvalId: z.string().min(1).max(200), approved: z.boolean(), reason: z.string().max(300).optional() }) }),
  z.object({ threadId, toolResult: z.object({ toolCallId: z.string().min(1).max(200), output: z.unknown() }) }),
]);
export type RunBody = z.infer<typeof runBody>;

export const runParams = z.object({ id: z.uuid("No such run.") });
export type RunParams = z.infer<typeof runParams>;
