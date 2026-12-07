import { sql } from "drizzle-orm";
import { index, jsonb, pgTable, primaryKey, text, timestamp, uuid, vector } from "drizzle-orm/pg-core";
import { project } from "./projects";
import { run } from "./runs";
import { tsvector } from "./types";

/** Something the agent made or found: a plan, copy, research, a video, a review, a post. */
export const artifact = pgTable(
  "artifact",
  {
    id: uuid().primaryKey().defaultRandom(),
    projectId: uuid()
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    runId: uuid().references(() => run.id, { onDelete: "set null" }),
    type: text().notNull(),
    title: text().notNull(),
    /** Set when the artifact has an outside id, such as a video's job id, so later tools can link to it. */
    ref: text(),
    body: jsonb().notNull(),
    embedding: vector({ dimensions: 1024 }),
    /** Title words weigh more than words inside the result. */
    tsv: tsvector().generatedAlwaysAs(
      sql`setweight(to_tsvector('english', "title"), 'A') || setweight(jsonb_to_tsvector('english', "body", '["string"]'), 'B')`,
    ),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.projectId, t.type, t.createdAt), index().on(t.ref), index("artifact_tsv").using("gin", t.tsv), index("artifact_embedding").using("hnsw", t.embedding.op("vector_cosine_ops"))],
);

export const artifactLink = pgTable(
  "artifact_link",
  {
    fromId: uuid()
      .notNull()
      .references(() => artifact.id, { onDelete: "cascade" }),
    toId: uuid()
      .notNull()
      .references(() => artifact.id, { onDelete: "cascade" }),
    relation: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.fromId, t.toId, t.relation] })],
);
