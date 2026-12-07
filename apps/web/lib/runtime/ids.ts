let uid = 0;

/** Unique, sortable-enough ids for client-side messages and nodes. */
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(++uid).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** "plan my week, then write captions for it" → "Plan my week, then write captio…" */
export function titleFrom(text: string, max = 34) {
  const t = text.replace(/\s+/g, " ").trim();
  const s = t.length > max ? `${t.slice(0, max - 2).trim()}…` : t;
  return s.charAt(0).toUpperCase() + s.slice(1);
}
