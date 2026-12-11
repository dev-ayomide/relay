import type { DAYS, PlanItem } from "./schemas";

/**
 * One change to the content calendar. The agent's tool decides it; the server applies it to the
 * saved calendar and the browser to the one on screen, with the same function, so they agree.
 * Posts are found by day, then platform and words of the title: ids differ between the copies.
 */

type Day = (typeof DAYS)[number];
type Fields = Pick<PlanItem, "day" | "time" | "platform" | "format" | "title" | "caption">;
export type PostMatch = { day: Day; platform?: PlanItem["platform"]; title?: string };

export type CalendarEdit = { op: "add"; post: Fields & { id: string } } | { op: "update"; match: PostMatch; set: Partial<Fields> } | { op: "remove"; match: PostMatch };

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** The one post a match points at: its index, "none", or "many" when the words don't settle it. */
export function findPost(calendar: Pick<PlanItem, "day" | "platform" | "title">[], m: PostMatch): number | "none" | "many" {
  let found = calendar.map((p, i) => ({ p, i })).filter(({ p }) => p.day === m.day && (!m.platform || p.platform === m.platform));
  if (found.length > 1 && m.title) {
    const want = words(m.title);
    const score = (t: string) => [...words(t)].filter((w) => want.has(w)).length;
    const best = Math.max(...found.map(({ p }) => score(p.title)));
    if (best > 0) found = found.filter(({ p }) => score(p.title) === best);
  }
  return found.length === 1 ? found[0].i : found.length ? "many" : "none";
}

export function applyEdit<T extends PlanItem>(calendar: T[], e: CalendarEdit): T[] {
  if (e.op === "add") return [...calendar, { ...e.post, status: "draft" } as T];
  const i = findPost(calendar, e.match);
  if (typeof i !== "number") return calendar;
  if (e.op === "remove") return calendar.filter((_, n) => n !== i);
  return calendar.map((p, n) => (n === i ? { ...p, ...e.set } : p));
}
