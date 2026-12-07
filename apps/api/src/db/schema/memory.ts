import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgEnum, pgTable, primaryKey, real, smallint, text, timestamp, uniqueIndex, uuid, vector } from "drizzle-orm/pg-core";
import { artifact } from "./artifacts";
import { project } from "./projects";
import { run } from "./runs";
import { thread } from "./threads";
import { tsvector } from "./types";


/**
 * Embedding size for voyage-4-lite. Stored as `vector`, not `halfvec`: halfvec needs pgvector 0.7+,
 * and the cloud test database has 0.6. Halving the size later is one migration.
 */
export const EMBED_DIM = 1024;

export const blockLabel = pgEnum("block_label", ["brand", "voice", "goals", "rules"]);
export const memoryKind = pgEnum("memory_kind", ["preference", "fact", "constraint", "entity", "lesson"]);
export const memorySource = pgEnum("memory_source", ["user", "system", "agent", "site", "external"]);

/**
 * A pinned block of the brand: always in the prompt. Versioned: an edit closes the live row and adds
 * a new one, so the old wording is kept. Only the user writes these.
 */
export const coreBlock = pgTable(
  "core_block",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    label: blockLabel().notNull(),
    text: text().notNull(),
    charLimit: integer().notNull(),
    version: integer().notNull().default(1),
    source: memorySource().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    supersededAt: timestamp({ withTimezone: true }),
  },
  (t) => [uniqueIndex("core_block_live").on(t.projectId, t.label).where(sql`${t.supersededAt} is null`)],
);

/**
 * Facts and lessons. A fact that changes is never overwritten: the old row gets `invalidAt` and
 * `supersededBy`, so "what did I say before?" still has an answer.
 */
export const memory = pgTable(
  "memory",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    kind: memoryKind().notNull(),
    text: text().notNull(),
    entities: text().array().notNull().default(sql`'{}'::text[]`),
    importance: real().notNull().default(0.5),
    confidence: real().notNull().default(1),
    source: memorySource().notNull(),
    /** The message, run or URL it came from. */
    sourceRef: text(),
    validFrom: timestamp({ withTimezone: true }).notNull().defaultNow(),
    invalidAt: timestamp({ withTimezone: true }),
    supersededBy: uuid(),
    embedding: vector({ dimensions: EMBED_DIM }),
    tsv: tsvector().generatedAlwaysAs(sql`to_tsvector('english', "text")`),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index("memory_live").on(t.projectId, t.kind).where(sql`${t.invalidAt} is null`),
    index("memory_tsv").using("gin", t.tsv),
    index("memory_embedding").using("hnsw", t.embedding.op("vector_cosine_ops")),
  ],
);

/** The posts and reviews for (+1) or against (−1) a lesson. */
export const lessonEvidence = pgTable(
  "lesson_evidence",
  {
    lessonId: uuid()
      .notNull()
      .references(() => memory.id, { onDelete: "cascade" }),
    artifactId: uuid()
      .notNull()
      .references(() => artifact.id, { onDelete: "cascade" }),
    direction: smallint().notNull(),
    weight: real().notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.lessonId, t.artifactId] })],
);

/** Dated notes that stand in for older chat messages in the prompt. The messages themselves are kept. */
export const observation = pgTable(
  "observation",
  {
    id: uuid().primaryKey().defaultRandom(),
    threadId: uuid()
      .notNull()
      .references(() => thread.id, { onDelete: "cascade" }),
    text: text().notNull(),
    coversFrom: timestamp({ withTimezone: true }).notNull(),
    coversTo: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.threadId, t.coversTo)],
);

export const memoryOp = pgEnum("memory_op", ["add", "update", "supersede", "forget", "recall", "edit_block"]);

/** Every change to memory, so it can be traced and undone. */
export const memoryEvent = pgTable(
  "memory_event",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    op: memoryOp().notNull(),
    targetId: uuid(),
    before: jsonb(),
    after: jsonb(),
    source: memorySource().notNull(),
    runId: uuid().references(() => run.id, { onDelete: "set null" }),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.projectId, t.at)],
);
