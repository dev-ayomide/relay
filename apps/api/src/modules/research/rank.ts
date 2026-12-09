import { headline, type SourcePost } from "@/integrations/sources";

/**
 * What one follower is typically worth in each count, per platform: the stand-in for "normal" when
 * an account's own history couldn't be read. Rough by design; the card says which basis was used.
 */
const PER_FOLLOWER: Record<SourcePost["platform"], { views?: number; likes: number }> = {
  tiktok: { views: 0.25, likes: 0.02 },
  youtube: { views: 0.1, likes: 0.004 },
  bluesky: { likes: 0.01 },
  instagram: { views: 0.15, likes: 0.02 },
};

export type Ranked = SourcePost & {
  metric: "views" | "likes";
  value?: number;
  /** The count this post was expected to get. */
  normal?: number;
  basis?: "account" | "followers";
  /** value ÷ normal: 3 means three times its usual. */
  lift?: number;
};

export function measure(p: SourcePost): Ranked {
  const metric = headline(p);
  const value = p.counts[metric];
  const typical = PER_FOLLOWER[p.platform][metric];
  const [normal, basis] =
    p.accountMedian && p.accountMedian > 0
      ? ([p.accountMedian, "account"] as const)
      : p.followers && typical
        ? ([Math.max(p.followers * typical, 1), "followers"] as const)
        : ([undefined, undefined] as const);
  return { ...p, metric, value, normal, basis, lift: value !== undefined && normal ? value / normal : undefined };
}

/**
 * Posts that beat their own account's normal by the most come first: 20,000 views on an account that
 * usually gets 800 says more than a million on a celebrity's. A follower count is a much rougher
 * guess at normal (a small account's viral post can be "1,000×"), so those lifts are capped at 10×
 * and count for half, on a log scale. Posts with no way to judge normal go last; posts with no count at all are dropped.
 */
export function rank(posts: SourcePost[]): Ranked[] {
  const score = (p: Ranked) => {
    if (p.lift === undefined) return -Infinity;
    const lift = Math.max(p.basis === "account" ? p.lift : Math.min(p.lift, 10), 1e-6);
    return Math.log2(lift) * (p.basis === "account" ? 1 : 0.5);
  };
  return posts
    .map(measure)
    .filter((p) => p.value !== undefined)
    .sort((a, b) => score(b) - score(a) || (b.value ?? 0) - (a.value ?? 0));
}

/**
 * "12× their usual" against the account's own history. Against followers only the plain numbers are
 * fair to show ("1.1M views on 6k followers"); a multiplier off a guessed baseline would overclaim.
 * Nothing when the post didn't stand out.
 */
export function beats(p: Ranked) {
  if (p.lift === undefined || p.lift < 1.5) return undefined;
  if (p.basis === "followers") return `${compact(p.value ?? 0)} ${p.metric} on ${compact(p.followers ?? 0)} followers`;
  const x = p.lift >= 10 ? Math.round(p.lift) : Math.round(p.lift * 10) / 10;
  return `${x}× their usual`;
}

export const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));
