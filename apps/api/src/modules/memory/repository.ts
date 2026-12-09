import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { BlockLabel, MemoryKind, MemorySource } from "@relay/shared/memory";
import { db, type Tx } from "@/db/client";
import { artifact, coreBlock, lessonEvidence, memory, memoryEvent, message, observation, run, runStep } from "@/db/schema";
import { logger } from "@/config/logger";
import { errorDetails } from "@/http/errors";
import type { Hit } from "./search";

export type MemoryRow = typeof memory.$inferSelect;
export type BlockRow = typeof coreBlock.$inferSelect;
export type NewMemory = { kind: MemoryKind; text: string; source: MemorySource; sourceRef?: string; importance?: number; confidence?: number; entities?: string[]; embedding?: number[] | null };
type Event = { op: (typeof memoryEvent.$inferInsert)["op"]; targetId?: string; before?: unknown; after?: unknown; source: MemorySource; runId?: string };

/**
 * Whether this database has the BM25 indexes (migration 0003 adds them where Neon's lakebase_text
 * exists). Measured on Neon, BM25 put the right memory first 18 times in 20 against 15 for plain
 * full text; elsewhere plain full text is what there is. Checked once per process.
 */
let bm25: Promise<boolean> | undefined;
const hasBm25 = () =>
  (bm25 ??= db()
    .execute<{ n: number }>(sql`select count(*)::int as n from pg_indexes where indexname in ('memory_bm25', 'artifact_bm25')`)
    .then((r) => Number(r.rows[0]?.n) === 2)
    .catch(() => false));

/** BM25 first; if it ever fails, say so once and use plain full text from then on. */
async function keyword<T>(withBm25: () => Promise<T>, plain: () => Promise<T>) {
  if (!(await hasBm25())) return plain();
  try {
    return await withBm25();
  } catch (e) {
    logger.warn("BM25 search failed; using plain full-text search", { error: errorDetails(e) });
    bm25 = Promise.resolve(false);
    return plain();
  }
}

const vec = (v: number[]) => `[${v.join(",")}]`;
const shown = (m: Pick<MemoryRow, "id" | "kind" | "text">) => ({ id: m.id, kind: m.kind, text: m.text });

export class MemoryRepository {
  /* ---------------- pinned blocks ---------------- */

  blocks = (projectId: string) => db().select().from(coreBlock).where(and(eq(coreBlock.projectId, projectId), isNull(coreBlock.supersededAt)));

  /** A new version of a block. The old one is closed, not overwritten. */
  setBlock = (projectId: string, label: BlockLabel, text: string, charLimit: number, source: MemorySource) =>
    db().transaction(async (tx) => {
      const [old] = await tx
        .update(coreBlock)
        .set({ supersededAt: new Date() })
        .where(and(eq(coreBlock.projectId, projectId), eq(coreBlock.label, label), isNull(coreBlock.supersededAt)))
        .returning();
      const [row] = await tx
        .insert(coreBlock)
        .values({ projectId, label, text, charLimit, source, version: (old?.version ?? 0) + 1 })
        .returning();
      await this.log(tx, projectId, { op: "edit_block", targetId: row.id, before: old ? { label, text: old.text } : null, after: { label, text }, source });
      return row;
    });

  /* ---------------- facts and lessons ---------------- */

  live = (projectId: string, kinds?: MemoryKind[], limit = 50) =>
    db()
      .select()
      .from(memory)
      .where(and(eq(memory.projectId, projectId), isNull(memory.invalidAt), kinds ? inArray(memory.kind, kinds) : undefined))
      .orderBy(desc(memory.importance), desc(memory.createdAt))
      .limit(limit);

  get = async (projectId: string, id: string) => {
    const [row] = await db()
      .select()
      .from(memory)
      .where(and(eq(memory.projectId, projectId), eq(memory.id, id)))
      .limit(1);
    return row;
  };

  /** Everything for the panel: what holds now, what used to, and the latest changes. */
  everything = async (projectId: string) => {
    const [rows, evidence, events] = await Promise.all([
      db().select().from(memory).where(eq(memory.projectId, projectId)).orderBy(desc(memory.createdAt)).limit(300),
      db()
        .select({ lessonId: lessonEvidence.lessonId, supports: sql<number>`count(*) filter (where ${lessonEvidence.direction} > 0)::int`, against: sql<number>`count(*) filter (where ${lessonEvidence.direction} < 0)::int` })
        .from(lessonEvidence)
        .innerJoin(memory, eq(memory.id, lessonEvidence.lessonId))
        .where(eq(memory.projectId, projectId))
        .groupBy(lessonEvidence.lessonId),
      db().select().from(memoryEvent).where(eq(memoryEvent.projectId, projectId)).orderBy(desc(memoryEvent.at)).limit(30),
    ]);
    return { rows, evidence, events };
  };

  add = async (projectId: string, m: NewMemory, runId?: string, tx?: Tx) => {
    const write = async (t: Tx) => {
      const [row] = await t
        .insert(memory)
        .values({ projectId, ...m, embedding: m.embedding ?? null })
        .returning();
      await this.log(t, projectId, { op: "add", targetId: row.id, after: shown(row), source: m.source, runId });
      return row;
    };
    return tx ? write(tx) : db().transaction(write);
  };

  /** Closes the old fact and adds the new one, in one transaction: "post at 6pm" → "post at 8pm". */
  supersede = (projectId: string, oldId: string, m: NewMemory, runId?: string) =>
    db().transaction(async (tx) => {
      const [old] = await tx
        .update(memory)
        .set({ invalidAt: new Date() })
        .where(and(eq(memory.projectId, projectId), eq(memory.id, oldId), isNull(memory.invalidAt)))
        .returning();
      if (!old) return undefined;
      const [row] = await tx
        .insert(memory)
        .values({ projectId, ...m, embedding: m.embedding ?? null })
        .returning();
      await tx.update(memory).set({ supersededBy: row.id }).where(eq(memory.id, old.id));
      await this.log(tx, projectId, { op: "supersede", targetId: row.id, before: shown(old), after: shown(row), source: m.source, runId });
      return row;
    });

  /** Same fact, more detail. The wording before is kept in the event log. */
  update = (projectId: string, id: string, text: string, source: MemorySource, embedding: number[] | null, runId?: string) =>
    db().transaction(async (tx) => {
      const [old] = await tx
        .select()
        .from(memory)
        .where(and(eq(memory.projectId, projectId), eq(memory.id, id), isNull(memory.invalidAt)))
        .for("update");
      if (!old) return undefined;
      const [row] = await tx.update(memory).set({ text, embedding }).where(eq(memory.id, id)).returning();
      await this.log(tx, projectId, { op: "update", targetId: id, before: shown(old), after: shown(row), source, runId });
      return row;
    });

  /** Stops it being true from now. The row stays, so history and undo still work. */
  forget = (projectId: string, id: string, source: MemorySource, runId?: string) =>
    db().transaction(async (tx) => {
      const [row] = await tx
        .update(memory)
        .set({ invalidAt: new Date() })
        .where(and(eq(memory.projectId, projectId), eq(memory.id, id), isNull(memory.invalidAt)))
        .returning();
      if (row) await this.log(tx, projectId, { op: "forget", targetId: id, before: shown(row), source, runId });
      return row;
    });

  touch = async (ids: string[]) => {
    if (ids.length) await db().update(memory).set({ lastUsedAt: new Date() }).where(inArray(memory.id, ids));
  };

  logRecall = (projectId: string, query: string, ids: string[], runId?: string) =>
    db().transaction((tx) => this.log(tx, projectId, { op: "recall", after: { query: query.slice(0, 200), ids }, source: "agent", runId }));

  private log = async (tx: Tx, projectId: string, e: Event) => {
    await tx.insert(memoryEvent).values({ projectId, ...e, before: e.before ?? null, after: e.after ?? null });
  };

  /* ---------------- search ---------------- */

  /** Keyword matches on facts and lessons, best first. `query` is an OR query (search.ts `orQuery`). */
  keywordMemories = async (projectId: string, query: string, past: boolean, limit = 30): Promise<Hit[]> => {
    if (!query) return [];
    const live = and(eq(memory.projectId, projectId), past ? undefined : isNull(memory.invalidAt));
    const rows = await keyword(
      () => {
        // <@> is the negative BM25 score: lower is better, 0 is no match.
        const score = sql`${memory.tsv} <@> to_bm25query(to_tsvector('english', ${query}), 'memory_bm25')`;
        return db().select().from(memory).where(and(live, sql`${score} < 0`)).orderBy(score).limit(limit);
      },
      () => {
        const q = sql`to_tsquery('english', ${query})`;
        return db().select().from(memory).where(and(live, sql`${memory.tsv} @@ ${q}`)).orderBy(sql`ts_rank_cd(${memory.tsv}, ${q}) desc`).limit(limit);
      },
    );
    return rows.map(memoryHit);
  };

  vectorMemories = async (projectId: string, embedding: number[], past: boolean, limit = 30): Promise<Hit[]> => {
    const distance = sql`${memory.embedding} <=> ${vec(embedding)}::vector`;
    const rows = await db()
      .select()
      .from(memory)
      .where(and(eq(memory.projectId, projectId), past ? undefined : isNull(memory.invalidAt), isNotNull(memory.embedding), sql`${distance} < 0.65`))
      .orderBy(distance)
      .limit(limit);
    return rows.map(memoryHit);
  };

  keywordArtifacts = async (projectId: string, query: string, types: string[] | undefined, limit = 30): Promise<Hit[]> => {
    if (!query) return [];
    const fields = { id: artifact.id, type: artifact.type, title: artifact.title, createdAt: artifact.createdAt };
    const mine = and(eq(artifact.projectId, projectId), types?.length ? inArray(artifact.type, types) : undefined);
    const rows = await keyword(
      () => {
        const score = sql`${artifact.tsv} <@> to_bm25query(to_tsvector('english', ${query}), 'artifact_bm25')`;
        return db().select(fields).from(artifact).where(and(mine, sql`${score} < 0`)).orderBy(score).limit(limit);
      },
      () => {
        const q = sql`to_tsquery('english', ${query})`;
        return db().select(fields).from(artifact).where(and(mine, sql`${artifact.tsv} @@ ${q}`)).orderBy(sql`ts_rank_cd(${artifact.tsv}, ${q}) desc`).limit(limit);
      },
    );
    return rows.map(artifactHit);
  };

  vectorArtifacts = async (projectId: string, embedding: number[], types: string[] | undefined, limit = 30): Promise<Hit[]> => {
    const distance = sql`${artifact.embedding} <=> ${vec(embedding)}::vector`;
    const rows = await db()
      .select({ id: artifact.id, type: artifact.type, title: artifact.title, createdAt: artifact.createdAt })
      .from(artifact)
      .where(and(eq(artifact.projectId, projectId), types?.length ? inArray(artifact.type, types) : undefined, isNotNull(artifact.embedding), sql`${distance} < 0.65`))
      .orderBy(distance)
      .limit(limit);
    return rows.map(artifactHit);
  };

  /** The newest work of some types, for "what did we make last?" when no words match. */
  latestArtifacts = async (projectId: string, types: string[] | undefined, limit = 5): Promise<Hit[]> => {
    const rows = await db()
      .select({ id: artifact.id, type: artifact.type, title: artifact.title, createdAt: artifact.createdAt })
      .from(artifact)
      .where(and(eq(artifact.projectId, projectId), types?.length ? inArray(artifact.type, types) : undefined))
      .orderBy(desc(artifact.createdAt))
      .limit(limit);
    return rows.map(artifactHit);
  };

  artifact = async (projectId: string, id: string) => {
    const [row] = await db()
      .select()
      .from(artifact)
      .where(and(eq(artifact.projectId, projectId), eq(artifact.id, id)))
      .limit(1);
    return row;
  };

  setArtifactEmbedding = async (id: string, embedding: number[]) => {
    await db().update(artifact).set({ embedding }).where(eq(artifact.id, id));
  };

  /** Live facts and past work saved without a vector (no key then, or Voyage refused), newest first. */
  unembedded = async (projectId: string, limit: number) => {
    const [facts, work] = await Promise.all([
      db()
        .select({ id: memory.id, text: memory.text })
        .from(memory)
        .where(and(eq(memory.projectId, projectId), isNull(memory.invalidAt), isNull(memory.embedding)))
        .orderBy(desc(memory.validFrom))
        .limit(limit),
      db()
        .select({ id: artifact.id, text: sql<string>`concat_ws('. ', ${artifact.body}->>'title', ${artifact.title})` })
        .from(artifact)
        .where(and(eq(artifact.projectId, projectId), isNull(artifact.embedding)))
        .orderBy(desc(artifact.createdAt))
        .limit(limit),
    ]);
    return { facts, work };
  };

  setMemoryEmbedding = async (id: string, embedding: number[]) => {
    await db().update(memory).set({ embedding }).where(eq(memory.id, id));
  };

  /* ---------------- chat notes ---------------- */

  observations = (threadId: string) => db().select().from(observation).where(eq(observation.threadId, threadId)).orderBy(asc(observation.coversTo));

  /** Messages memory hasn't compressed yet, oldest first. */
  unobserved = (threadId: string) =>
    db()
      .select({ id: message.id, role: message.role, parts: message.parts, createdAt: message.createdAt })
      .from(message)
      .where(and(eq(message.threadId, threadId), eq(message.observed, false)))
      .orderBy(asc(message.createdAt), asc(message.id));

  /** Saves the notes and marks the messages they replace, together. The messages themselves stay. */
  addObservation = (threadId: string, text: string, ids: string[], from: Date, to: Date) =>
    db().transaction(async (tx) => {
      await tx.insert(observation).values({ threadId, text, coversFrom: from, coversTo: to });
      await tx.update(message).set({ observed: true }).where(and(eq(message.threadId, threadId), inArray(message.id, ids)));
    });

  /** Which artifact holds each tool call's full result in this thread. */
  resultIds = async (threadId: string) => {
    const rows = await db()
      .select({ toolCallId: runStep.toolCallId, artifactId: runStep.resultRef })
      .from(runStep)
      .innerJoin(run, eq(run.id, runStep.runId))
      .where(and(eq(run.threadId, threadId), isNotNull(runStep.resultRef), gt(run.startedAt, sql`now() - interval '90 days'`)));
    return new Map(rows.map((r) => [r.toolCallId!, r.artifactId!]));
  };

  saveUsage = async (runId: string, usage: Record<string, number>) => {
    await db().update(run).set({ contextUsage: usage }).where(eq(run.id, runId));
  };
}

function memoryHit(m: MemoryRow): Hit {
  return { id: m.id, from: "memory", kind: m.kind, text: m.text, source: m.source, importance: m.importance, confidence: m.confidence, at: m.validFrom, invalidAt: m.invalidAt };
}

function artifactHit(a: { id: string; type: string; title: string; createdAt: Date }): Hit {
  return { id: a.id, from: "artifact", kind: a.type, text: a.title, source: "system", importance: 0.5, confidence: 1, at: a.createdAt };
}
