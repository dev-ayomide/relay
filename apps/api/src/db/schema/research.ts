import { index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/**
 * Public posts a platform already returned for a search, shared by every workspace and kept until
 * `expiresAt`. It holds only public data and links to no project, so one user's research can't
 * leak another's. An expired row is still a fallback when the platform is down (and the tool says so).
 */
export const researchSnapshot = pgTable(
  "research_snapshot",
  {
    id: uuid().primaryKey().defaultRandom(),
    platform: text().notNull(),
    /** topic, account or post */
    about: text().notNull(),
    /** The normalized query: lowercased words, a handle, or a post id. */
    query: text().notNull(),
    posts: jsonb().notNull(),
    fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex().on(t.platform, t.about, t.query), index().on(t.expiresAt)],
);
