import { z } from "zod";

// ---- Requests ----
export const threadParams = z.object({ id: z.uuid("No such chat.") });
export type ThreadParams = z.infer<typeof threadParams>;

export const updateThreadBody = z.object({ title: z.string().trim().min(1).max(120) });
export type UpdateThreadBody = z.infer<typeof updateThreadBody>;
