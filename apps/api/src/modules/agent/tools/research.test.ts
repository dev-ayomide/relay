import { describe, expect, it } from "vitest";
import type { ResearchOutput } from "@relay/shared/ui";
import { measure, type Ranked } from "@/modules/research/rank";
import { forModel, pick } from "./research";

const r = (id: string, platform: Ranked["platform"], author: string, views: number): Ranked =>
  measure({ platform, id, url: `https://x/${id}`, author, text: "", format: "video", postedAt: "", counts: { views }, accountMedian: 100 });

describe("pick", () => {
  it("shows each platform's best post, then the rest by rank, at most two per account", () => {
    const ranked = [r("a1", "tiktok", "a", 9000), r("a2", "tiktok", "a", 8000), r("a3", "tiktok", "a", 7000), r("b1", "tiktok", "b", 6000), r("y1", "youtube", "y", 500)];
    expect(pick(ranked, 4).map((p) => p.id)).toEqual(["a1", "a2", "b1", "y1"]);
  });
});

describe("what the model reads", () => {
  const out: ResearchOutput = {
    summary: "Honest numbers win.",
    about: "topic",
    query: "focus apps",
    sources: [
      { platform: "tiktok", found: 20 },
      { platform: "youtube", found: 0, error: "no key" },
    ],
    patterns: [{ name: "Honest numbers", share: 60, why: "Specific beats vague." }],
    posts: [{ id: "tiktok:1", creator: "@a", platform: "tiktok", views: "20k", viewsN: 0.02, er: "5%", hook: "I worked 8 hours", why: ["Confession"], length: "0:20", bg: ["#000", "#fff"], h: 200, url: "https://tiktok.com/@a/video/1", date: "2026-12-01T00:00:00Z", beats: "25× their usual" }],
    hashtags: [],
  };

  it("gives each post's platform, date, numbers and link, and the platforms that couldn't answer", () => {
    const text = forModel(out, false);
    expect(text).toContain("TikTok @a, 2026-12-01, 20k views, 25× their usual: \"I worked 8 hours\" https://tiktok.com/@a/video/1");
    expect(text).toContain("YouTube: none (no key)");
    expect(text).not.toContain("#000");
  });
});
