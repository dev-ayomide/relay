import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { workspace } from "./auth";
import { project } from "./projects";

export const jobStatus = pgEnum("job_status", ["queued", "running", "done", "failed", "cancelled"]);

/**
 * Work the API does on its own, at a set time: posting, measuring, watching, housekeeping.
 * One timer in the API process wakes for the next due row (see modules/schedule/runner.ts).
 */
export const job = pgTable(
  "job",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspaceId: uuid().references(() => workspace.id, { onDelete: "cascade" }),
    projectId: uuid().references(() => project.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    runAt: timestamp({ withTimezone: true }).notNull(),
    /** Stops the same job being queued twice, e.g. `publish:<post id>`. Free again once the job has finished. */
    uniqueKey: text(),
    status: jobStatus().notNull().default("queued"),
    attempts: integer().notNull().default(0),
    maxAttempts: integer().notNull().default(5),
    /** While running: the lease. A job whose lease has passed was cut off and is picked up again. */
    lockedUntil: timestamp({ withTimezone: true }),
    payload: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    lastError: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index().on(t.status, t.runAt),
    index().on(t.projectId, t.kind),
    uniqueIndex("job_open_key").on(t.uniqueKey).where(sql`${t.status} in ('queued', 'running')`),
  ],
);
