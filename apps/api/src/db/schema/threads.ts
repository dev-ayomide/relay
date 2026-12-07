import { boolean, index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { project } from "./projects";

export const startedBy = pgEnum("started_by", ["user", "agent"]);
export const messageRole = pgEnum("message_role", ["user", "assistant", "system"]);

export const thread = pgTable(
  "thread",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    title: text().notNull().default("New chat"),
    startedBy: startedBy().notNull().default("user"),
    lastReadAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.projectId, t.updatedAt)],
);

/** One AI SDK UI message. Its id is the SDK's, so a run that continues a message updates the same row. */
export const message = pgTable(
  "message",
  {
    id: text().primaryKey(),
    threadId: uuid()
      .notNull()
      .references(() => thread.id, { onDelete: "cascade" }),
    role: messageRole().notNull(),
    parts: jsonb().$type<unknown[]>().notNull(),
    /** Set once memory has read this message (phase 2). */
    observed: boolean().notNull().default(false),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.threadId, t.createdAt)],
);
