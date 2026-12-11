import type { PlanItem } from "@relay/shared/schemas";

const LIVE = new Set(["scheduled", "posting"]);

/**
 * The calendar the browser saved, with what only the server may change put back. A browser's copy
 * can be stale, and a post's state is the server's to set:
 * - An entry whose post is waiting or going out stays exactly as approved (time, caption, platform),
 *   and can't be dropped: it has to be cancelled first.
 * - An entry whose post went out (or failed) keeps that record and its status.
 * - A browser can't attach a post the server doesn't know.
 */
export function keepServerPosts(current: PlanItem[] | undefined, incoming: PlanItem[]): PlanItem[] {
  const byId = new Map((current ?? []).map((x) => [x.id, x]));
  const seen = new Set<string>();
  const out = incoming.map((x) => {
    seen.add(x.id);
    const was = byId.get(x.id);
    if (!was?.post) {
      const rest = { ...x };
      delete rest.post;
      return rest.status === "scheduled" || rest.status === "posted" ? { ...rest, status: "ready" as const } : rest;
    }
    if (LIVE.has(was.post.status)) return was;
    return { ...x, status: was.status, post: was.post };
  });
  for (const x of current ?? []) if (x.post && LIVE.has(x.post.status) && !seen.has(x.id)) out.push(x);
  return out;
}
