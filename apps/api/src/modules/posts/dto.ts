import { z } from "zod";

// ---- Requests ----
export const postParams = z.object({ id: z.uuid() });
export type PostParams = z.infer<typeof postParams>;
