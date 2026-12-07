import { projectContextSchema } from "@relay/shared/schemas";
import { z } from "zod";

// ---- Requests ----
export const runBody = z.object({
  messages: z.array(z.unknown()).min(1).max(80),
  project: projectContextSchema,
});
export type RunBody = z.infer<typeof runBody>;
