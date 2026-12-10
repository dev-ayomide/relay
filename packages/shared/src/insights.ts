/**
 * How an account's recent posts are doing, from real post data (linked accounts or a public
 * profile). Pure functions: no I/O, so they're shared by the tool and the tests.
 */

export type InsightPlatform = "facebook" | "instagram" | "tiktok";

export type InsightPost = {
  id: string;
  caption: string;
  /** When it was posted (ISO). */
  at?: string;
  url?: string;
  cover?: string;
  /** Plays, when the platform gives them (TikTok). */
  views?: number;
  likes: number;
  comments: number;
  shares: number;
  saves?: number;
};

export type AccountData = {
  platform: InsightPlatform;
  handle: string;
  /** "linked": read with the user's own login. "public": scraped from the public profile. */
  source: "linked" | "public";
  followers?: number;
  posts: InsightPost[];
  /** Anything the reader should know (a missing permission, a private account). */
  note?: string;
};

export type RankedPost = InsightPost & {
  interactions: number;
  /** interactions per 100 views, when views are known */
  rate?: number;
  /** This post against the account's normal (its median), by views when known, else interactions: 2 = twice the usual. */
  vsNormal?: number;
};

export type AccountStats = {
  platform: InsightPlatform;
  handle: string;
  source: AccountData["source"];
  followers?: number;
  note?: string;
  /** Posts we could read. */
  posts: number;
  /** Posts a week over the last 28 days. */
  perWeek: number;
  /** Days since the newest post, if dated. */
  daysSinceLast?: number;
  medianViews?: number;
  /** Median likes + comments + shares + saves per post. */
  medianInteractions: number;
  /** Median interactions per 100 views, when views are known. */
  engagementRate?: number;
  /** Median interactions of the last 7 days' posts vs the posts before them (+0.25 = 25% up). */
  trend?: number;
  best?: RankedPost;
  worst?: RankedPost;
  /** Newest first, up to 6. */
  recent: RankedPost[];
  /** The newest post, against the account's normal. */
  latest?: RankedPost;
  /** Posts far from the account's normal (at least 2× or at most half), newest first. Empty with too few posts to know a normal. */
  standouts: RankedPost[];
  /** Against the niche on the same platform (ratios), when research has a recent benchmark. */
  niche?: { views?: number; engagement?: number };
};

export type NicheBenchmark = { posts: number; medianViews: number; engagementRate: number };

/** What get_performance returns (and the chat card shows). */
export type InsightsOutput = {
  summary: string;
  accounts: AccountStats[];
  /** The niche's typical post per platform, from recent research. */
  benchmarks?: Partial<Record<InsightPlatform, NicheBenchmark>>;
  /** Before get_performance: one TikTok benchmark. Kept so saved chats still draw. */
  benchmark?: NicheBenchmark & { versus: { handle: string; views?: number; engagement?: number }[] };
  headline: string;
  takeaways: string[];
  next: string[];
  /** Accounts that couldn't be read, and why. */
  skipped: { what: string; why: string }[];
};

const DAY = 86_400_000;
/** Posts needed before an account has a "normal" worth comparing with. */
export const MIN_FOR_NORMAL = 4;
const STANDOUT = 2;

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export const interactionsOf = (p: InsightPost) => p.likes + p.comments + p.shares + (p.saves ?? 0);

function rank(p: InsightPost): RankedPost {
  const interactions = interactionsOf(p);
  return { ...p, interactions, rate: p.views ? (interactions / p.views) * 100 : undefined };
}

const time = (p: InsightPost) => (p.at ? Date.parse(p.at) : NaN);

export function analyze(a: AccountData, now = Date.now()): AccountStats {
  const posts = a.posts.map(rank);
  const dated = posts.filter((p) => !Number.isNaN(time(p))).sort((x, y) => time(y) - time(x));
  const withViews = posts.filter((p) => p.views !== undefined);

  const last28 = dated.filter((p) => now - time(p) <= 28 * DAY).length;
  const week = dated.filter((p) => now - time(p) <= 7 * DAY);
  const before = dated.filter((p) => now - time(p) > 7 * DAY);
  const trend = week.length && before.length ? ratioChange(median(week.map((p) => p.interactions)), median(before.map((p) => p.interactions))) : undefined;

  // Best and worst by views when the platform gives them (reach is what a post earns), else by interactions.
  const score = (p: RankedPost) => (withViews.length ? (p.views ?? 0) : p.interactions);
  const byScore = [...posts].sort((x, y) => score(y) - score(x));
  const normal = median(posts.map(score));
  if (posts.length >= MIN_FOR_NORMAL && normal > 0) for (const p of posts) p.vsNormal = sig3(score(p) / normal);
  const ordered = dated.length ? dated : posts;

  return {
    platform: a.platform,
    handle: a.handle,
    source: a.source,
    followers: a.followers,
    note: a.note,
    posts: posts.length,
    perWeek: Math.round((last28 / 4) * 10) / 10,
    daysSinceLast: dated[0] ? Math.floor((now - time(dated[0])) / DAY) : undefined,
    medianViews: withViews.length ? median(withViews.map((p) => p.views!)) : undefined,
    medianInteractions: median(posts.map((p) => p.interactions)),
    engagementRate: withViews.length ? round1(median(withViews.filter((p) => p.views).map((p) => p.rate!))) : undefined,
    trend,
    best: byScore[0],
    worst: byScore.length > 1 ? byScore.at(-1) : undefined,
    recent: ordered.slice(0, 6),
    latest: dated[0],
    standouts: ordered.filter((p) => p.vsNormal !== undefined && (p.vsNormal >= STANDOUT || p.vsNormal <= 1 / STANDOUT)).slice(0, 4),
  };
}

/** The niche's typical post, from the research scrape (views and engagement per 100 views). */
export function nicheBenchmark(posts: { views: number; likes: number; comments: number; shares: number; saves?: number }[]): NicheBenchmark | undefined {
  const seen = posts.filter((p) => p.views > 0);
  if (seen.length < 3) return undefined;
  return {
    posts: seen.length,
    medianViews: median(seen.map((p) => p.views)),
    engagementRate: round1(median(seen.map((p) => (interactionsOf({ ...p, id: "", caption: "" }) / p.views) * 100))),
  };
}

/** How an account compares with its niche: ratios (1.5 = 50% above the niche's median). */
export function versusNiche(s: AccountStats, b: NicheBenchmark | undefined) {
  if (!b) return undefined;
  return {
    views: s.medianViews !== undefined && b.medianViews ? sig3(s.medianViews / b.medianViews) : undefined,
    engagement: s.engagementRate !== undefined && b.engagementRate ? sig3(s.engagementRate / b.engagementRate) : undefined,
  };
}

/** Facts for the model, one block per account. Numbers only; the model writes the advice. */
export function describe(s: AccountStats, b?: NicheBenchmark): string {
  const vs = versusNiche(s, b);
  const lines = [
    `${label(s.platform)} ${s.handle} (${s.source === "linked" ? "linked account" : "public profile"})${s.followers !== undefined ? `, ${s.followers} followers` : ""}: ${s.posts} recent posts, ${s.perWeek}/week over 28 days${s.daysSinceLast !== undefined ? `, last post ${s.daysSinceLast} days ago` : ""}.`,
    `Median per post: ${s.medianViews !== undefined ? `${Math.round(s.medianViews)} views, ` : ""}${Math.round(s.medianInteractions)} interactions${s.engagementRate !== undefined ? ` (${s.engagementRate} per 100 views)` : ""}.`,
  ];
  if (s.trend !== undefined) lines.push(`Last 7 days vs before: ${pct(s.trend)} interactions per post.`);
  if (s.latest?.vsNormal !== undefined) lines.push(`Latest post (${s.daysSinceLast ?? "?"} days ago): "${clip(s.latest.caption)}" at ${relative(s.latest.vsNormal)} this account's normal.`);
  if (s.standouts.length) lines.push(`Far from normal: ${s.standouts.map((p) => `"${clip(p.caption, 50)}" ${relative(p.vsNormal!)}`).join("; ")}.`);
  else if (s.posts < MIN_FOR_NORMAL) lines.push(`Only ${s.posts} posts, too few to know this account's normal.`);
  if (s.best) lines.push(`Best: "${clip(s.best.caption)}" (${s.best.views !== undefined ? `${s.best.views} views, ` : ""}${s.best.interactions} interactions).`);
  if (s.worst) lines.push(`Weakest: "${clip(s.worst.caption)}" (${s.worst.views !== undefined ? `${s.worst.views} views, ` : ""}${s.worst.interactions} interactions).`);
  if (b && vs) lines.push(`Niche median (${b.posts} top posts): ${Math.round(b.medianViews)} views, ${b.engagementRate} per 100 views.${vs.views !== undefined ? ` This account's views are ${relative(vs.views)} that.` : ""}${vs.engagement !== undefined ? ` Engagement ${relative(vs.engagement)}.` : ""}`);
  if (s.note) lines.push(`Note: ${s.note}`);
  return lines.join("\n");
}

export const label = (p: InsightPlatform) => ({ facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok" })[p];
const ratioChange = (now: number, was: number) => (was > 0 ? round2(now / was - 1) : now > 0 ? 1 : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const sig3 = (n: number) => (n ? Number(n.toPrecision(3)) : 0);

/** A ratio people can read: 2.3×, 0.6×, or "0.1% of" for tiny ones (never "0×"). */
export function relative(ratio: number) {
  if (ratio >= 0.1) return `${Number(ratio.toFixed(ratio >= 10 ? 0 : 1))}×`;
  const p = ratio * 100;
  return `${p < 0.1 ? "<0.1" : Number(p.toPrecision(2))}% of`;
}
const pct = (n: number) => `${n >= 0 ? "+" : ""}${Math.round(n * 100)}%`;
const clip = (s: string, n = 70) => {
  const one = s.replace(/\s+/g, " ").trim() || "(no caption)";
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};
