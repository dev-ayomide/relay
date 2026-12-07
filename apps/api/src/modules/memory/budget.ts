/** The kinds of run that build a prompt. Wake-ups and content runs arrive in phases 3 and 4. */
export type RunKind = "chat" | "wake" | "content";

export const LAYERS = ["instructions", "brand", "playbook", "notes", "brief", "recent", "recalled", "request", "toolRoom"] as const;
export type Layer = (typeof LAYERS)[number];

/**
 * Token budget per layer, most stable first so providers can cache the prefix. Starting targets
 * from PLAN.md; the real use of each layer is saved on the run so they can be tuned.
 */
export const BUDGETS: Record<RunKind, Record<Layer, number>> = {
  chat: { instructions: 1800, brand: 900, playbook: 500, notes: 800, brief: 0, recent: 1500, recalled: 600, request: 200, toolRoom: 4000 },
  wake: { instructions: 1000, brand: 500, playbook: 300, notes: 0, brief: 300, recent: 0, recalled: 400, request: 500, toolRoom: 1500 },
  content: { instructions: 2000, brand: 900, playbook: 800, notes: 200, brief: 500, recent: 0, recalled: 1200, request: 300, toolRoom: 6000 },
};
