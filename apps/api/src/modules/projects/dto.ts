import { brandProfileSchema, DAYS, nichePatternSchema, nichePostSchema, PLATFORM, planItemSchema } from "@relay/shared/schemas";
import { z } from "zod";

// ---- Requests ----
export const projectParams = z.object({ id: z.uuid("No such project.") });
export type ProjectParams = z.infer<typeof projectParams>;

const goals = z.object({ aims: z.array(z.string().max(80)).max(4), perWeek: z.number().int().min(1).max(14) });
const copyItem = z.object({ id: z.string().max(120), text: z.string().max(4000), batch: z.string().max(200), createdAt: z.number(), pinned: z.boolean().optional() });
const research = z.object({ posts: z.array(nichePostSchema).max(40), patterns: z.array(nichePatternSchema).max(20), hashtags: z.array(z.string().max(60)).max(20), at: z.number() });
const calendar = z.array(planItemSchema.extend({ id: z.string().max(120), day: z.enum(DAYS) })).max(40);

export const studioSchema = z.object({ calendar: calendar.optional(), library: z.array(copyItem).max(200).optional(), research: research.optional() });

export const createProjectBody = z.object({
  name: z.string().trim().min(1).max(80),
  url: z.string().trim().max(300).default(""),
  tagline: z.string().max(300).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  profile: brandProfileSchema.optional().catch(undefined),
  goals: goals.optional(),
  connected: z.array(PLATFORM).max(3).default([]),
});
export type CreateProjectBody = z.infer<typeof createProjectBody>;

/** Studio fields are replaced one at a time, so an edit to the calendar can't undo new copy. */
export const updateProjectBody = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  url: z.string().trim().max(300).optional(),
  tagline: z.string().max(300).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  profile: brandProfileSchema.optional(),
  goals: goals.optional(),
  studio: studioSchema.optional(),
});
export type UpdateProjectBody = z.infer<typeof updateProjectBody>;
