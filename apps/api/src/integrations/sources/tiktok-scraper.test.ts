import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/env", () => ({ env: { apifyToken: "test-token" } }));
const { profileTikToks, topTikToks } = await import("./tiktok-scraper");

const item = (id: string, o: Record<string, unknown> = {}) => ({
  id,
  text: `post ${id}`,
  playCount: 1000,
  diggCount: 50,
  commentCount: 5,
  shareCount: 2,
  collectCount: 3,
  createTimeISO: "2026-12-01T10:00:00.000Z",
  webVideoUrl: `https://www.tiktok.com/@brand/video/${id}`,
  authorMeta: { name: "brand", fans: 5000 },
  videoMeta: { duration: 20, coverUrl: "https://p16.tiktokcdn.com/c.jpg" },
  ...o,
});

let lastBody: Record<string, unknown> = {};
function scraperReturns(items: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      lastBody = JSON.parse(String(init.body));
      return new Response(JSON.stringify(items), { status: 200, headers: { "Content-Type": "application/json" } });
    }),
  );
}

describe("Apify TikTok scraper", () => {
  beforeEach(() => (lastBody = {}));
  afterEach(() => vi.unstubAllGlobals());

  it("niche research skips ads and duplicates, sorts by views, and needs results", async () => {
    scraperReturns([item("a", { playCount: 10 }), item("b", { playCount: 900, isAd: true }), item("c", { playCount: 500 }), item("c"), { id: 1, broken: true }]);
    const posts = await topTikToks(["#deepwork", "focus", "study", "extra"]);
    expect(lastBody.hashtags).toEqual(["deepwork", "focus", "study"]);
    expect(posts.map((p) => p.id)).toEqual(["c", "a"]);
    expect(posts[0]).toMatchObject({ caption: "post c", author: "brand", followers: 5000, views: 500, likes: 50, saves: 3, seconds: 20, at: "2026-12-01T10:00:00.000Z" });

    scraperReturns([item("x", { isAd: true })]);
    await expect(topTikToks(["deepwork"])).rejects.toThrow(/No public TikToks/);
  });

  it("a profile read keeps branded posts (brands' own posts are flagged as ads) but not pinned ones", async () => {
    scraperReturns([
      item("old-hit", { isPinned: true, playCount: 4_200_000, createTimeISO: "2025-06-10T14:00:00.000Z" }),
      item("new", { isAd: true, createTimeISO: "2026-12-04T19:00:00.000Z" }),
      item("older", { isAd: true, createTimeISO: "2026-12-02T19:00:00.000Z" }),
    ]);
    const posts = await profileTikToks("https://www.tiktok.com/@Brand");
    expect(lastBody).toMatchObject({ profiles: ["brand"], profileSorting: "latest" });
    expect(posts.map((p) => p.id)).toEqual(["new", "older"]);
  });

  it("a private or empty profile returns no posts instead of failing", async () => {
    scraperReturns([]);
    expect(await profileTikToks("@private_account")).toEqual([]);
  });

  it("refuses a malformed scraper response", async () => {
    scraperReturns({ error: "actor failed" });
    await expect(profileTikToks("@brand")).rejects.toThrow(/unexpected/);
  });
});
