import type { PlanItem } from "@relay/shared/schemas";

/**
 * A calendar post and its versions on other platforms. Each version is its own calendar entry (one
 * platform each, as the agent and posting expect); entries that share `group` are the same idea.
 */

export type Platform = PlanItem["platform"];

/** The entries in a post's group, the post itself first when it has no group. */
export function groupOf(calendar: PlanItem[], post: PlanItem): PlanItem[] {
  if (!post.group) return [post];
  return calendar.filter((p) => p.group === post.group);
}

/** The caption most of the group uses. Versions with another caption are customized. */
export function sharedCaption(group: PlanItem[]): string {
  const counts = new Map<string, number>();
  for (const p of group) counts.set(p.caption ?? "", (counts.get(p.caption ?? "") ?? 0) + 1);
  let best = "";
  let n = 0;
  for (const p of group) {
    const c = counts.get(p.caption ?? "") ?? 0;
    if (c > n) [best, n] = [p.caption ?? "", c];
  }
  return best;
}

export const isCustom = (group: PlanItem[], post: PlanItem) => group.length > 1 && (post.caption ?? "") !== sharedCaption(group);

/** A new shared caption: every version still using the old one gets it; customized ones keep theirs. */
export function setSharedCaption(group: PlanItem[], caption: string): Map<string, string> {
  const old = sharedCaption(group);
  return new Map(group.filter((p) => (p.caption ?? "") === old).map((p) => [p.id, caption]));
}

/** A version of `post` for another platform, in the same group and slot, with the shared caption. */
export function versionFor(post: PlanItem, group: PlanItem[], platform: Platform, id: string, groupId: string): PlanItem {
  const next: PlanItem = { ...post, id, platform, group: groupId, caption: sharedCaption(group) || undefined, status: "draft" };
  delete next.instagram;
  delete next.tiktok;
  return next;
}

/** Caption length limits, and how many hashtags each platform takes before it looks like spam. */
export const LIMITS: Record<Platform, { chars: number; tags: number }> = {
  instagram: { chars: 2200, tags: 30 },
  tiktok: { chars: 2200, tags: 10 },
  facebook: { chars: 5000, tags: 5 },
};

export function captionCheck(platform: Platform, caption: string): string | null {
  const { chars, tags } = LIMITS[platform];
  if (caption.length > chars) return `Too long by ${(caption.length - chars).toLocaleString()} characters.`;
  const n = caption.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
  if (n > tags) return `${n} hashtags: keep it to ${tags} or fewer.`;
  return null;
}

/** "18:30" → 18 and 30. */
export function clock(t: string): { h: number; m: number } {
  const [h, m] = t.split(":").map(Number);
  return { h: Math.min(23, Math.max(0, h || 0)), m: Math.min(59, Math.max(0, m || 0)) };
}

/** 18, 30 → "6:30 PM"; 9, 0 → "9 AM" when `short`. */
export function hourLabel(h: number, m = 0, short = false): string {
  const hh = h % 12 || 12;
  const ap = h < 12 ? "AM" : "PM";
  return short && !m ? `${hh} ${ap}` : `${hh}:${String(m).padStart(2, "0")} ${ap}`;
}
