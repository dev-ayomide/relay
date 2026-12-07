import { z } from "zod";

// ---- Requests ----
export const jobParams = z.object({ id: z.string().min(1).max(100) });
export type JobParams = z.infer<typeof jobParams>;
