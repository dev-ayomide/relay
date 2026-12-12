import { index, integer, jsonb, pgEnum, pgTable, real, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { post } from "./posts";
import { project } from "./projects";
import { thread } from "./threads";

/** A post's numbers at 2, 24 and 72 hours after it went out. */
export const metricSnapshot = pgTable(
  "metric_snapshot",
  {
    id: uuid().primaryKey().defaultRandom(),
    postId: uuid()
      .notNull()
      .references(() => post.id, { onDelete: "cascade" }),
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    /** Hours after posting this was meant for (2, 24 or 72). */
    hours: integer().notNull(),
    views: integer(),
    likes: integer().notNull().default(0),
    comments: integer().notNull().default(0),
    shares: integer().notNull().default(0),
    saves: integer(),
    /** This post against the account's normal (its median): 2 = twice the usual. Null when there aren't enough posts to say. */
    vsNormal: real(),
    takenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex().on(t.postId, t.hours), index().on(t.projectId, t.takenAt)],
);

export const signalStatus = pgEnum("signal_status", ["new", "suggested", "held", "dropped"]);

/**
 * Something plain code noticed that may be worth telling the user. Scored before any model runs:
 * importance × urgency × certainty. Most are dropped or wait; at most three a day become suggestions.
 */
export const signal = pgTable(
  "signal",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    /** post_above_normal, empty_days, saved_date, login_expiring, watched_hit, watched_topic, follow_up, agent_suggestion, example. */
    kind: text().notNull(),
    /** Drops repeats: the same key isn't raised twice within a week. */
    key: text().notNull(),
    importance: real().notNull(),
    urgency: real().notNull(),
    certainty: real().notNull(),
    /** After lowering for similar suggestions the user dismissed. */
    score: real().notNull().default(0),
    /** What happened, in a sentence, and the numbers behind it. */
    summary: text().notNull(),
    payload: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    status: signalStatus().notNull().default("new"),
    /** Why it was held or dropped. */
    reason: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** A held signal no longer matters after this. */
    expiresAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.projectId, t.key, t.createdAt), index().on(t.status)],
);

export const suggestionStatus = pgEnum("suggestion_status", ["preparing", "sent", "done", "dismissed", "failed"]);

/** A signal that passed the judge: the agent prepares a draft and starts a chat with the user. */
export const suggestion = pgTable(
  "suggestion",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    signalId: uuid()
      .notNull()
      .references(() => signal.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    threadId: uuid().references(() => thread.id, { onDelete: "set null" }),
    status: suggestionStatus().notNull().default("preparing"),
    /** A demo control made it: shown as an example. */
    example: integer().notNull().default(0),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    answeredAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.projectId, t.createdAt), uniqueIndex().on(t.signalId)],
);

export const watchKind = pgEnum("watch_kind", ["account", "topic"]);

/** Accounts and topics the daily "Watch the niche" job checks. */
export const watch = pgTable(
  "watch",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    kind: watchKind().notNull(),
    platform: text().notNull().default("tiktok"),
    /** A handle without @, or a hashtag/topic. */
    value: text().notNull(),
    lastCheckedAt: timestamp({ withTimezone: true }),
    /** Post ids already reported, so a hit isn't raised twice. */
    seen: jsonb().$type<string[]>().notNull().default([]),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** Set when the user (or the agent, for them) stopped watching it: kept so memory doesn't add it back. */
    stoppedAt: timestamp({ withTimezone: true }),
  },
  (t) => [uniqueIndex().on(t.projectId, t.kind, t.platform, t.value)],
);
