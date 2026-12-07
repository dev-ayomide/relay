import type { BrandProfile, NichePattern, NichePost, PlanItem } from "@relay/shared/schemas";
import { index, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { workspace } from "./auth";
import { socialAccount } from "./social";

export type ProjectGoals = { aims: string[]; perWeek: number };
export type CopyItem = { id: string; text: string; batch: string; createdAt: number; pinned?: boolean };
export type ResearchState = { posts: NichePost[]; patterns: NichePattern[]; hashtags: string[]; at: number };
/** What the Studio panel edits: the calendar, the copy library and the latest research. */
export type StudioState = { calendar?: PlanItem[]; library?: CopyItem[]; research?: ResearchState };

export const project = pgTable(
  "project",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    name: text().notNull(),
    url: text().notNull().default(""),
    tagline: text().notNull().default(""),
    color: text().notNull().default("#5B5BF6"),
    profile: jsonb().$type<BrandProfile>(),
    goals: jsonb().$type<ProjectGoals>(),
    studio: jsonb().$type<StudioState>().notNull().default({}),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.workspaceId)],
);

export const projectAccount = pgTable(
  "project_account",
  {
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    socialAccountId: uuid()
      .notNull()
      .references(() => socialAccount.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.socialAccountId] }), index().on(t.socialAccountId)],
);
