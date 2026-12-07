import type { MemoryKind, MemorySource } from "@relay/shared/memory";

/** How far each source is believed. Provenance, not how sure the text sounds, decides trust. */
export const TRUST: Record<MemorySource, number> = { user: 1, system: 1, agent: 0.7, site: 0.6, external: 0.3 };

export type Hit = {
  id: string;
  /** Where it lives: a fact or lesson, or a piece of past work. */
  from: "memory" | "artifact";
  kind: MemoryKind | string;
  text: string;
  source: MemorySource;
  importance: number;
  confidence: number;
  at: Date;
  invalidAt?: Date | null;
};

/** Reciprocal Rank Fusion: merges ranked lists without comparing their scores. */
export function fuse(lists: string[][], k = 60) {
  const score = new Map<string, number>();
  for (const list of lists) list.forEach((id, rank) => score.set(id, (score.get(id) ?? 0) + 1 / (k + rank + 1)));
  return score;
}

const DAY = 86_400_000;
/** Facts fade with a 30-day half-life. Rules, lessons and past work don't: they stay true until changed. */
const FADES = new Set(["preference", "fact", "entity"]);

export function recency(h: Pick<Hit, "kind" | "at" | "from">, now = Date.now()) {
  if (h.from === "artifact" || !FADES.has(h.kind)) return 1;
  const days = Math.max(0, (now - h.at.getTime()) / DAY);
  return 0.5 ** (days / 30);
}

/** Fused rank, weighted by recency, importance, confidence and trust in the source. Best first. */
export function rank(hits: Hit[], lists: string[][], now = Date.now()) {
  const rrf = fuse(lists);
  return hits
    .map((h) => ({ hit: h, score: (rrf.get(h.id) ?? 0) * recency(h, now) * (0.5 + h.importance) * h.confidence * TRUST[h.source] }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
}

/**
 * The words of a search as an OR query for Postgres full-text search. Only letters and digits get
 * through, so nothing the user types can change the query's syntax.
 */
export function orQuery(text: string) {
  const words = [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [])].slice(0, 24);
  return words.join(" | ");
}
