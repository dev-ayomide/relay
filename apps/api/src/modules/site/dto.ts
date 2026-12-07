import { z } from "zod";

// ---- Requests ----
export const readBody = z.object({ url: z.string().min(1).max(300) });
export type ReadBody = z.infer<typeof readBody>;
