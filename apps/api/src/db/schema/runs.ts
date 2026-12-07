import { index, integer, jsonb, pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { project } from "./projects";
import { thread } from "./threads";

export const runTrigger = pgEnum("run_trigger", ["chat", "schedule", "signal"]);
export const runStatus = pgEnum("run_status", ["running", "done", "failed", "stopped"]);
export const stepStatus = pgEnum("step_status", ["running", "done", "failed"]);

export const run = pgTable(
  "run",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    threadId: uuid().references(() => thread.id, { onDelete: "cascade" }),
    /** The signal that woke the agent (phase 4). */
    signalId: uuid(),
    trigger: runTrigger().notNull().default("chat"),
    status: runStatus().notNull().default("running"),
    /** The assistant message this run writes. */
    messageId: text(),
    error: text(),
    costCents: integer().notNull().default(0),
    /** Tokens each context layer used, for tuning the budgets. */
    contextUsage: jsonb().$type<Record<string, number>>(),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index().on(t.threadId, t.startedAt), index().on(t.status)],
);

export const runStep = pgTable(
  "run_step",
  {
    id: uuid().primaryKey().defaultRandom(),
    runId: uuid()
      .notNull()
      .references(() => run.id, { onDelete: "cascade" }),
    n: integer().notNull(),
    tool: text().notNull(),
    toolCallId: text(),
    input: jsonb(),
    /** The artifact holding the full result. */
    resultRef: uuid(),
    status: stepStatus().notNull().default("running"),
    error: text(),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [unique().on(t.runId, t.n)],
);
