import { interactionsOf, median, MIN_FOR_NORMAL, type InsightPost } from "@relay/shared/insights";
import { DAYS, type PlanItem } from "@relay/shared/schemas";

/** A signal must score at least this (importance × urgency × certainty) to become a suggestion. */
export const THRESHOLD = 0.4;
/** Suggestions a workspace gets a day. The rest wait for tomorrow or are dropped. */
export const DAILY_CAP = 3;
/** Each recent dismissal of the same kind halves its score. */
const DISMISS_FACTOR = 0.5;

export type Candidate = { id: string; kind: string; key: string; importance: number; urgency: number; certainty: number };
export type Verdict = { id: string; score: number } & ({ to: "suggest" } | { to: "hold" | "drop"; reason: string });

/**
 * Decides which signals reach the user, with no model call. Repeats are dropped, each is scored,
 * those under the threshold are dropped, and the best go out until today's cap; the rest wait.
 */
export function judge(signals: Candidate[], o: { sentToday: number; recentKeys: ReadonlySet<string>; dismissed: ReadonlyMap<string, number>; cap?: number; threshold?: number }): Verdict[] {
  const cap = o.cap ?? DAILY_CAP;
  const threshold = o.threshold ?? THRESHOLD;
  const seen = new Set(o.recentKeys);
  const scored = signals.map((s) => ({ s, score: round(s.importance * s.urgency * s.certainty * DISMISS_FACTOR ** (o.dismissed.get(s.kind) ?? 0)) })).sort((a, b) => b.score - a.score);
  let sent = o.sentToday;
  return scored.map(({ s, score }): Verdict => {
    if (seen.has(s.key)) return { id: s.id, score, to: "drop", reason: "Already raised this week." };
    seen.add(s.key);
    if (score < threshold) return { id: s.id, score, to: "drop", reason: `Scored ${score.toFixed(2)}, under ${threshold.toFixed(2)}.` };
    if (sent >= cap) return { id: s.id, score, to: "hold", reason: `Today's ${cap} suggestions have already gone out.` };
    sent++;
    return { id: s.id, score, to: "suggest" };
  });
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/* ---------------- detectors: plain code that raises signals ---------------- */

export type Raised = Omit<Candidate, "id"> & { summary: string; payload?: Record<string, unknown>; expiresInDays?: number };

/** How one post did against the account's normal (the median of its other posts). */
export function versusNormal(target: InsightPost, others: InsightPost[]) {
  const rest = others.filter((p) => p.id !== target.id);
  const byViews = target.views !== undefined && rest.some((p) => p.views !== undefined);
  const score = (p: InsightPost) => (byViews ? (p.views ?? 0) : interactionsOf(p));
  if (rest.length < MIN_FOR_NORMAL) return { vsNormal: undefined, normal: undefined, value: score(target), by: byViews ? "views" : "interactions" } as const;
  const normal = median(rest.map(score));
  return { vsNormal: normal > 0 ? Math.round((score(target) / normal) * 100) / 100 : undefined, normal, value: score(target), by: byViews ? "views" : "interactions" } as const;
}

/** A post at twice the account's normal or more: worth a follow-up while it's hot. */
export function postAboveNormal(o: { postId: string; platform: string; title: string; hours: number; vsNormal?: number; value: number; normal?: number; by: string }): Raised | null {
  if (!o.vsNormal || o.vsNormal < 2 || !o.normal) return null;
  const name = o.platform[0].toUpperCase() + o.platform.slice(1);
  return {
    kind: "post_above_normal",
    key: `post_above_normal:${o.postId}`,
    importance: 0.8,
    urgency: o.hours <= 24 ? 0.9 : 0.6,
    certainty: o.hours >= 24 ? 0.9 : 0.6,
    summary: `Your ${name} post “${o.title}” has ${o.vsNormal}× your usual ${o.by} after ${o.hours} hours (${fmt(o.value)} vs ${fmt(o.normal)}).`,
    payload: { postId: o.postId, platform: o.platform, hours: o.hours, vsNormal: o.vsNormal },
    expiresInDays: 2,
  };
}

/** Three or more days of the week with nothing planned or scheduled. */
export function emptyDays(calendar: PlanItem[]): Raised | null {
  const used = new Set(calendar.map((x) => x.day));
  const empty = DAYS.filter((d) => !used.has(d));
  if (empty.length < 3) return null;
  return {
    kind: "empty_days",
    key: `empty_days:${empty.join(",")}`,
    importance: 0.6,
    urgency: 0.7,
    certainty: 1,
    summary: `${empty.length} days this week have nothing planned: ${empty.join(", ")}.`,
    payload: { days: empty },
    expiresInDays: 2,
  };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Dates in a saved fact ("Launch on 20 Dec", "December 31"), as the next such day from `now`. */
export function datesIn(text: string, now: Date): Date[] {
  const out: Date[] = [];
  const m = "(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
  const patterns = [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${m}`, "gi"), new RegExp(`\\b${m}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "gi")];
  for (const [i, re] of patterns.entries())
    for (const x of text.matchAll(re)) {
      const day = Number(i === 0 ? x[1] : x[2]);
      const month = MONTHS.indexOf((i === 0 ? x[2] : x[1]).slice(0, 3).toLowerCase());
      if (month < 0 || day < 1 || day > 31) continue;
      let d = new Date(Date.UTC(now.getUTCFullYear(), month, day));
      if (d.getTime() < now.getTime() - 86_400_000) d = new Date(Date.UTC(now.getUTCFullYear() + 1, month, day));
      out.push(d);
    }
  return out;
}

/** A saved date (a launch, an event) within the next 14 days. Nearer is more urgent. */
export function savedDates(facts: { id: string; text: string }[], now: Date): Raised[] {
  const out: Raised[] = [];
  for (const f of facts)
    for (const d of datesIn(f.text, now)) {
      const days = Math.round((d.getTime() - now.getTime()) / 86_400_000);
      if (days < 0 || days > 14) continue;
      out.push({
        kind: "saved_date",
        key: `saved_date:${f.id}:${d.toISOString().slice(0, 10)}`,
        importance: 0.7,
        urgency: days <= 3 ? 1 : days <= 7 ? 0.85 : 0.65,
        certainty: 0.75,
        summary: `“${f.text}” is ${days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}.`,
        payload: { memoryId: f.id, date: d.toISOString().slice(0, 10), days },
        expiresInDays: Math.max(1, days),
      });
    }
  return out;
}

/** A linked login that stops working within 7 days, so posts would fail. */
export function loginsExpiring(accounts: { platform: string; handle: string; expiresAt: Date | null }[], now: Date): Raised[] {
  return accounts.flatMap((a) => {
    if (!a.expiresAt || a.platform === "tiktok") return [];
    const days = Math.floor((a.expiresAt.getTime() - now.getTime()) / 86_400_000);
    if (days > 7) return [];
    return [
      {
        kind: "login_expiring",
        key: `login_expiring:${a.platform}:${a.handle}:${a.expiresAt.toISOString().slice(0, 10)}`,
        importance: 0.9,
        urgency: days <= 2 ? 1 : 0.7,
        certainty: 1,
        summary: days < 0 ? `The ${a.platform} login for ${a.handle} has expired.` : `The ${a.platform} login for ${a.handle} expires in ${days} day${days === 1 ? "" : "s"}.`,
        payload: { platform: a.platform, handle: a.handle, days },
        expiresInDays: Math.max(1, days),
      },
    ];
  });
}

/** A linked login that already stopped working (revoked, password changed): posts to it would fail. Once a week at most. */
export function loginBroken(a: { platform: string; handle: string }): Raised {
  const name = a.platform === "tiktok" ? "TikTok" : a.platform === "instagram" ? "Instagram" : "Facebook";
  return {
    kind: "login_expiring",
    key: `login_broken:${a.platform}:${a.handle}`,
    importance: 0.9,
    urgency: 1,
    certainty: 1,
    summary: `The ${name} login for ${a.handle} stopped working, so I can't post to it or read its numbers. Reconnect it from Link accounts.`,
    payload: { platform: a.platform, handle: a.handle, days: -1 },
    expiresInDays: 3,
  };
}

/** A watched account's post far above that account's own normal, in the last two days. */
export function watchedHits(handle: string, posts: InsightPost[], seen: ReadonlySet<string>, now: Date): Raised[] {
  return posts.flatMap((p) => {
    if (seen.has(p.id) || !p.at || now.getTime() - new Date(p.at).getTime() > 2 * 86_400_000) return [];
    const r = versusNormal(p, posts);
    if (!r.vsNormal || r.vsNormal < 3 || !r.normal) return [];
    return [
      {
        kind: "watched_hit",
        key: `watched_hit:${handle}:${p.id}`,
        importance: 0.7,
        urgency: 0.8,
        certainty: 0.8,
        summary: `@${handle} has a post at ${r.vsNormal}× their usual ${r.by} (${fmt(r.value)} vs ${fmt(r.normal)}): “${p.caption.slice(0, 80)}”.`,
        payload: { handle, postId: p.id, url: p.url, vsNormal: r.vsNormal, caption: p.caption.slice(0, 300) },
        expiresInDays: 2,
      },
    ];
  });
}

const fmt = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));

/**
 * "Watch the niche" for a topic: among recent search results, a post far above the others, in its
 * first two days. The results are the normal here, since a topic has no account of its own.
 */
export function topicHits(topic: string, posts: InsightPost[], seen: ReadonlySet<string>, now: Date): Raised[] {
  return posts.flatMap((p) => {
    if (seen.has(p.id) || !p.at || now.getTime() - new Date(p.at).getTime() > 2 * 86_400_000) return [];
    const r = versusNormal(p, posts);
    if (!r.vsNormal || r.vsNormal < 5 || !r.normal) return [];
    return [
      {
        kind: "watched_topic",
        key: `watched_topic:${topic}:${p.id}`,
        importance: 0.6,
        urgency: 0.8,
        certainty: 0.8,
        summary: `A new TikTok about “${topic}” has ${r.vsNormal}× the ${r.by} of other recent posts on it (${fmt(r.value)} vs ${fmt(r.normal)}): “${p.caption.slice(0, 80)}”.`,
        payload: { topic, postId: p.id, url: p.url, vsNormal: r.vsNormal, caption: p.caption.slice(0, 300) },
        expiresInDays: 2,
      },
    ];
  });
}

/** A follow-up the agent set for itself has come due. It counts against the day's suggestions like any other. */
export function followUpDue(o: { jobId: string; note: string; setOn: string; threadId?: string }): Raised {
  return {
    kind: "follow_up",
    key: `follow_up:${o.jobId}`,
    importance: 0.8,
    urgency: 1,
    certainty: 1,
    summary: `Following up, as I said I would on ${o.setOn}: ${o.note}`,
    payload: { note: o.note, threadId: o.threadId },
    expiresInDays: 3,
  };
}

export type SuggestWhen = "today" | "this_week" | "whenever";
const SUGGEST_URGENCY: Record<SuggestWhen, { urgency: number; days: number }> = { today: { urgency: 1, days: 1 }, this_week: { urgency: 0.8, days: 7 }, whenever: { urgency: 0.65, days: 14 } };

/** A proposal the agent made with the suggest tool. The same title isn't proposed twice. */
export function agentSuggestion(o: { title: string; why: string; when: SuggestWhen }): Raised {
  const u = SUGGEST_URGENCY[o.when];
  return {
    kind: "agent_suggestion",
    key: `agent_suggestion:${o.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`,
    importance: 0.75,
    urgency: u.urgency,
    certainty: 0.9,
    summary: `${o.title}. ${o.why}`,
    payload: { title: o.title, why: o.why, when: o.when },
    expiresInDays: u.days,
  };
}
