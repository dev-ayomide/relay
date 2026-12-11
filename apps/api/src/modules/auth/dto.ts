import { z } from "zod";

// ---- Requests ----
export const loginBody = z.object({
  username: z.string().trim().toLowerCase().min(1).max(64),
  password: z.string().min(1).max(200),
});
export type LoginBody = z.infer<typeof loginBody>;

/** The browser's IANA time zone, e.g. Africa/Lagos. */
export const timezoneBody = z.object({
  timezone: z
    .string()
    .min(1)
    .max(64)
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en-GB", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "That isn't a time zone."),
});
export type TimezoneBody = z.infer<typeof timezoneBody>;

// ---- Responses ----
export type Me = { user: { id: string; username: string; role: "owner" | "judge" }; workspace: { id: string; timezone: string } };
