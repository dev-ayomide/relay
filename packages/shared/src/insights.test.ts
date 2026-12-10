import { describe as suite, expect, it } from "vitest";
import { analyze, describe, median, nicheBenchmark, relative, versusNiche, type AccountData, type InsightPost } from "./insights";

const NOW = Date.parse("2026-12-06T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();
const post = (id: string, d: number, o: Partial<InsightPost> = {}): InsightPost => ({ id, caption: `post ${id}`, at: daysAgo(d), likes: 0, comments: 0, shares: 0, ...o });

suite("median", () => {
  it("handles odd, even and empty lists", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBe(0);
  });
});

suite("analyze", () => {
  const account: AccountData = {
    platform: "tiktok",
    handle: "@relay",
    source: "public",
    followers: 1200,
    posts: [
      post("a", 1, { views: 4000, likes: 300, comments: 20, shares: 10, saves: 70 }), // 400 interactions, 10/100 views
      post("b", 3, { views: 1000, likes: 40, comments: 5, shares: 5 }), // 50, 5/100
      post("c", 10, { views: 500, likes: 20, comments: 0, shares: 0 }), // 20, 4/100
      post("d", 20, { views: 2000, likes: 60, comments: 10, shares: 10 }), // 80, 4/100
      post("e", 40, { views: 800, likes: 30, comments: 0, shares: 0 }), // outside 28 days
    ],
  };
  const s = analyze(account, NOW);

  it("counts cadence over the last 28 days", () => {
    expect(s.posts).toBe(5);
    expect(s.perWeek).toBe(1); // 4 posts / 4 weeks
    expect(s.daysSinceLast).toBe(1);
  });

  it("takes medians of views, interactions and engagement rate", () => {
    expect(s.medianViews).toBe(1000);
    expect(s.medianInteractions).toBe(50);
    expect(s.engagementRate).toBe(4);
  });

  it("compares the last week with the posts before it", () => {
    // last 7 days: 400, 50 → 225. Before: 20, 80, 30 → 30. 225/30 - 1 = 6.5
    expect(s.trend).toBe(6.5);
  });

  it("ranks best and worst by views, newest first in recent", () => {
    expect(s.best?.id).toBe("a");
    expect(s.worst?.id).toBe("c");
    expect(s.recent.map((p) => p.id)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("puts each post against the account's normal, and picks out the ones far from it", () => {
    // Views 4000, 1000, 500, 2000, 800 → normal (median) 1000.
    expect(s.recent.map((p) => p.vsNormal)).toEqual([4, 1, 0.5, 2, 0.8]);
    expect(s.latest).toMatchObject({ id: "a", vsNormal: 4 });
    expect(s.standouts.map((p) => p.id)).toEqual(["a", "c", "d"]);
    expect(describe(s)).toContain("at 4× this account's normal");
  });

  it("has no normal with too few posts, and says so", () => {
    const few = analyze({ platform: "instagram", handle: "x", source: "linked", posts: [post("a", 1, { likes: 50 }), post("b", 2, { likes: 5 })] }, NOW);
    expect(few.latest?.vsNormal).toBeUndefined();
    expect(few.standouts).toEqual([]);
    expect(describe(few)).toContain("too few to know");
  });

  it("falls back to interactions when there are no views (Facebook)", () => {
    const fb = analyze({ platform: "facebook", handle: "Page", source: "linked", posts: [post("x", 2, { likes: 5 }), post("y", 3, { likes: 50, comments: 4 })] }, NOW);
    expect(fb.medianViews).toBeUndefined();
    expect(fb.engagementRate).toBeUndefined();
    expect(fb.best?.id).toBe("y");
    expect(fb.medianInteractions).toBe(29.5);
  });

  it("copes with no posts and undated posts", () => {
    const empty = analyze({ platform: "instagram", handle: "x", source: "linked", posts: [] }, NOW);
    expect(empty).toMatchObject({ posts: 0, perWeek: 0, medianInteractions: 0, recent: [] });
    expect(empty.best).toBeUndefined();
    const undated = analyze({ platform: "instagram", handle: "x", source: "linked", posts: [{ id: "u", caption: "", likes: 3, comments: 0, shares: 0 }] }, NOW);
    expect(undated.trend).toBeUndefined();
    expect(undated.daysSinceLast).toBeUndefined();
    expect(undated.recent).toHaveLength(1);
    expect(undated.worst).toBeUndefined();
  });
});

suite("relative", () => {
  it("never rounds a small ratio down to 0×", () => {
    expect(relative(2.345)).toBe("2.3×");
    expect(relative(0.5)).toBe("0.5×");
    expect(relative(12.4)).toBe("12×");
    expect(relative(0.0012)).toBe("0.12% of");
    expect(relative(0.0000001)).toBe("<0.1% of");
  });
});

suite("niche comparison", () => {
  const niche = [
    { views: 100_000, likes: 8_000, comments: 500, shares: 500, saves: 1_000 }, // 10
    { views: 50_000, likes: 2_000, comments: 200, shares: 300, saves: 0 }, // 5
    { views: 20_000, likes: 1_000, comments: 100, shares: 100, saves: 0 }, // 6
    { views: 0, likes: 10, comments: 0, shares: 0 }, // ignored
  ];

  it("builds a benchmark from posts with views", () => {
    expect(nicheBenchmark(niche)).toEqual({ posts: 3, medianViews: 50_000, engagementRate: 6 });
    expect(nicheBenchmark(niche.slice(0, 2))).toBeUndefined();
  });

  it("states the account relative to the niche", () => {
    const s = analyze({ platform: "tiktok", handle: "@a", source: "public", posts: [post("a", 1, { views: 25_000, likes: 2_000, comments: 400, shares: 600 })] }, NOW);
    const b = nicheBenchmark(niche)!;
    expect(versusNiche(s, b)).toEqual({ views: 0.5, engagement: 2 });
    const text = describe(s, b);
    expect(text).toContain("views are 0.5× that");
    expect(text).toContain("Engagement 2×");
    expect(versusNiche(s, undefined)).toBeUndefined();
  });
});
