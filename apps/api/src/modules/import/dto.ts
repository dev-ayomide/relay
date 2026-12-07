import { brandProfileSchema, PLATFORM } from "@relay/shared/schemas";
import { z } from "zod";
import { studioSchema } from "@/modules/projects/dto";

// ---- Requests ----
/**
 * Projects saved in a browser before sign-in existed. Old saves may not match today's rules, so
 * anything optional that doesn't validate is dropped rather than failing the whole import.
 */
const chat = z.object({ title: z.string().max(120).catch("Imported chat"), ui: z.array(z.unknown()).max(300).catch([]) });
const savedProject = z.object({
  name: z.string().trim().min(1).max(80),
  url: z.string().max(300).catch(""),
  tagline: z.string().max(300).optional().catch(undefined),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().catch(undefined),
  profile: brandProfileSchema.optional().catch(undefined),
  goals: z.object({ aims: z.array(z.string().max(80)).max(4), perWeek: z.number().int().min(1).max(14) }).optional().catch(undefined),
  connected: z.array(PLATFORM).max(3).catch([]),
  calendar: studioSchema.shape.calendar.catch(undefined),
  library: studioSchema.shape.library.catch(undefined),
  research: studioSchema.shape.research.catch(undefined),
  chats: z.array(chat).max(50).catch([]),
});
export const importBody = z.object({ projects: z.array(savedProject).min(1).max(20) });
export type ImportBody = z.infer<typeof importBody>;

// ---- Responses ----
export type ImportResult = { projects: number; chats: number; skipped: number };
