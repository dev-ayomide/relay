import { z } from "zod";

export const BLOCK_LABELS = ["brand", "voice", "goals", "rules"] as const;
export type BlockLabel = (typeof BLOCK_LABELS)[number];

/** Most characters each pinned block may hold. Pinned blocks are in every prompt, so they stay small. */
export const BLOCK_LIMITS: Record<BlockLabel, number> = { brand: 1200, voice: 600, goals: 600, rules: 800 };

export const MEMORY_KINDS = ["preference", "fact", "constraint", "entity", "lesson"] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];
export type MemorySource = "user" | "system" | "agent" | "site" | "external";

export type CoreBlockView = {
  label: BlockLabel;
  text: string;
  limit: number;
  /** "derived" means nobody has written it yet: it's built from the brand profile and goals. */
  source: MemorySource | "derived";
  version: number;
  updatedAt?: string;
};

export type MemoryView = {
  id: string;
  kind: MemoryKind;
  text: string;
  source: MemorySource;
  confidence: number;
  validFrom: string;
  /** Set when it stopped being true: replaced by something newer, or forgotten. */
  invalidAt?: string;
  supersededBy?: string;
  /** Lessons only: how many posts or reviews support (+) or contradict (−) it. */
  evidence?: { supports: number; against: number };
};

export type MemoryEventView = { id: string; op: string; text: string; source: MemorySource; at: string };

/** Everything the Memory panel shows for one project. */
export type MemoryPanel = {
  blocks: CoreBlockView[];
  /** Facts and lessons that hold now. */
  current: MemoryView[];
  /** Facts that were replaced or forgotten, newest first. */
  past: MemoryView[];
  events: MemoryEventView[];
};

export const blockEditSchema = z.object({ text: z.string().trim().max(1200) });
export const memoryEditSchema = z.object({ text: z.string().trim().min(3).max(500) });
export const memoryAddSchema = z.object({ text: z.string().trim().min(3).max(500), kind: z.enum(["preference", "fact", "constraint", "entity"]).default("fact") });
