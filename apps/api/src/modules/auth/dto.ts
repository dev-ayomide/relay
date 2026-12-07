import { z } from "zod";

// ---- Requests ----
export const loginBody = z.object({
  username: z.string().trim().toLowerCase().min(1).max(64),
  password: z.string().min(1).max(200),
});
export type LoginBody = z.infer<typeof loginBody>;

// ---- Responses ----
export type Me = { user: { id: string; username: string; role: "owner" | "judge" }; workspace: { id: string; timezone: string } };
