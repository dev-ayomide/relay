import { describe, expect, it, vi } from "vitest";
import type { SourceAdapter, SourcePost } from "@/integrations/sources";
import { videoIdFrom } from "@/integrations/sources/youtube";
import { beats, measure, rank } from "./rank";
import { keyFor, ResearchService } from "./service";
import type { ResearchRepository, Snapshot } from "./repository";

const post = (o: Partial<SourcePost> & Pick<SourcePost, "id">): SourcePost => ({
  platform: "tiktok",
  url: `https://example.com/${o.id}`,
  author: "someone",
  text: "",
  format: "video",
  postedAt: "2026-12-01T00:00:00Z",
  counts: {},
  ...o,
});

describe("ranking", () => {
  it("ranks by how far a post beats its own account's normal, not by raw size", () => {
    const small = post({ id: "small", counts: { views: 20_000 }, accountMedian: 800 });
    const celeb = post({ id: "celeb", counts: { views: 1_000_000 }, accountMedian: 900_000 });
    expect(rank([celeb, small]).map((p) => p.id)).toEqual(["small", "celeb"]);
    expect(beats(measure(small))).toBe("25× their usual");
    expect(beats(measure(celeb))).toBeUndefined();
  });

  it("falls back to follower count, says so, and ranks posts with no baseline last", () => {
    const byFollowers = measure(post({ id: "f", counts: { views: 50_000 }, followers: 10_000 }));
    expect(byFollowers.basis).toBe("followers");
    expect(beats(byFollowers)).toBe("50k views on 10k followers");
    const none = post({ id: "none", counts: { views: 5_000_000 } });
    expect(rank([none, post({ id: "f", counts: { views: 50_000 }, followers: 10_000 })]).map((p) => p.id)).toEqual(["f", "none"]);
  });

  it("trusts an account's own normal over a follower guess", () => {
    const viral = post({ id: "viral", counts: { views: 2_000_000 }, followers: 900 });
    const proven = post({ id: "proven", counts: { views: 60_000 }, accountMedian: 2_000 });
    expect(rank([viral, proven]).map((p) => p.id)).toEqual(["proven", "viral"]);
  });

  it("uses likes where a platform has no views, and drops posts with no count at all", () => {
    const sky = measure(post({ id: "b", platform: "bluesky", counts: { likes: 300 }, accountMedian: 20 }));
    expect(sky.metric).toBe("likes");
    expect(sky.lift).toBe(15);
    expect(rank([post({ id: "empty", counts: {} })])).toEqual([]);
  });
});

describe("research cache", () => {
  const adapter = (o: Partial<SourceAdapter> = {}): SourceAdapter => ({ platform: "youtube", supports: ["topic"], unavailable: () => undefined, freshHours: 24, fetch: vi.fn(async () => [post({ id: "live", platform: "youtube", counts: { views: 1 } })]), ...o });
  const repo = (saved?: Snapshot) => ({ find: vi.fn(async () => saved), save: vi.fn(async () => {}), latestForHashtags: vi.fn() }) as unknown as ResearchRepository & { save: ReturnType<typeof vi.fn> };
  const l = { about: "topic" as const, query: "Focus  Apps" };

  it("shares one key per search, whatever the spacing or case", () => {
    expect(keyFor("topic", "Focus  Apps")).toBe(keyFor("topic", "focus apps"));
    expect(keyFor("topic", "focus apps", ["DeepWork", "#focus"])).toBe("focus apps #deepwork #focus");
  });

  it("uses a fresh saved result without asking the platform", async () => {
    const a = adapter();
    const r = await new ResearchService(repo({ posts: [post({ id: "saved" })], fetchedAt: new Date(), fresh: true })).gather([a], l);
    expect(a.fetch).not.toHaveBeenCalled();
    expect(r.posts.map((p) => p.id)).toEqual(["saved"]);
  });

  it("asks the platform when the saved result is stale, and saves what it gets", async () => {
    const store = repo({ posts: [post({ id: "old" })], fetchedAt: new Date(0), fresh: false });
    const r = await new ResearchService(store).gather([adapter()], l);
    expect(r.posts.map((p) => p.id)).toEqual(["live"]);
    expect(store.save).toHaveBeenCalled();
  });

  it("falls back to the old result when the platform fails, and says when it's from", async () => {
    const failing = adapter({ fetch: async () => Promise.reject(new Error("down")) });
    const r = await new ResearchService(repo({ posts: [post({ id: "old" })], fetchedAt: new Date("2026-12-01T00:00:00Z"), fresh: false })).gather([failing], l);
    expect(r.posts.map((p) => p.id)).toEqual(["old"]);
    expect(r.statuses[0]).toMatchObject({ platform: "youtube", found: 1, cached: "2026-12-01T00:00:00.000Z" });
  });

  it("reports platforms that can't help instead of leaving them out", async () => {
    const r = await new ResearchService(repo()).gather(
      [adapter({ platform: "instagram", supports: ["account"] }), adapter({ platform: "tiktok", unavailable: () => "no Apify token" })],
      l,
    );
    expect(r.statuses).toEqual([
      { platform: "instagram", found: 0, error: "Instagram research can't look up a topic yet." },
      { platform: "tiktok", found: 0, error: "no Apify token" },
    ]);
  });
});

describe("youtube links", () => {
  it("finds the video id in every link shape", () => {
    for (const url of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ?t=3", "https://youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube.com/watch?feature=x&v=dQw4w9WgXcQ"])
      expect(videoIdFrom(url)).toBe("dQw4w9WgXcQ");
    expect(videoIdFrom("https://example.com/watch?v=dQw4w9WgXcQ")).toBe("");
  });
});
