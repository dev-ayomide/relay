import { index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { project } from "./projects";
import { thread } from "./threads";

export const postPlatform = pgEnum("post_platform", ["facebook", "instagram", "tiktok"]);
/**
 * scheduled → posting → published | draft (saved privately) | failed (nothing went out) |
 * unsure (it may have gone out: the user is asked before anything is tried again) | cancelled.
 */
export const postStatus = pgEnum("post_status", ["scheduled", "posting", "published", "draft", "processing", "failed", "unsure", "cancelled"]);

/** A post Relay sends, or will send at an approved time. Exactly what was approved: changing it needs a new approval. */
export const post = pgTable(
  "post",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    /** The chat where it was approved; failures are reported there too. */
    threadId: uuid().references(() => thread.id, { onDelete: "set null" }),
    platform: postPlatform().notNull(),
    caption: text().notNull(),
    /** What make_media made (video, carousel or image), or none for the sample reel. */
    mediaId: text(),
    visibility: text().$type<"private" | "public">(),
    /** The calendar entry it fills, if any. */
    planItemId: text(),
    /** When it goes out. */
    scheduledFor: timestamp({ withTimezone: true }).notNull(),
    status: postStatus().notNull().default("scheduled"),
    /** The platform's id and link once posted. */
    externalId: text(),
    url: text(),
    error: text(),
    /** Extra facts for measuring and the inbox. */
    meta: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    postedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.projectId, t.scheduledFor), index().on(t.status)],
);
