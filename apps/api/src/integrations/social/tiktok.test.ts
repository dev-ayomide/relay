import { afterEach, describe, expect, it, vi } from "vitest";
import { normalizeHandle } from "@/integrations/sources/tiktok-scraper";
import { tiktokPosts } from "./tiktok";

describe("normalizeHandle", () => {
  it("accepts handles and profile links in the shapes people paste", () => {
    expect(normalizeHandle("@Notion")).toBe("notion");
    expect(normalizeHandle("notion")).toBe("notion");
    expect(normalizeHandle("https://www.tiktok.com/@cal.com")).toBe("cal.com");
    expect(normalizeHandle("tiktok.com/@some_user/video/7312345678?lang=en")).toBe("some_user");
    expect(normalizeHandle("  @tempo.app  ")).toBe("tempo.app");
  });

  it("rejects things that can't be a handle", () => {
    expect(normalizeHandle("")).toBe("");
    expect(normalizeHandle("a")).toBe("");
    expect(normalizeHandle("has spaces in it")).toBe("");
  });
});

/** Answer TikTok API calls by path. */
function fakeTikTok(routes: Record<string, () => { status?: number; body: unknown }>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const path = new URL(url).pathname;
      const hit = Object.entries(routes).find(([p]) => path.includes(p));
      const r = hit ? hit[1]() : { status: 404, body: {} };
      return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "Content-Type": "application/json" } });
    }),
  );
}

describe("tiktokPosts (linked account insights)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const ok = { code: "ok", message: "" };

  it("maps videos to posts with dates and counts", async () => {
    fakeTikTok({
      "/user/info/": () => ({ body: { data: { user: { display_name: "Relay", follower_count: 42 } }, error: ok } }),
      "/video/list/": () => ({ body: { data: { videos: [{ id: "v1", title: "Hook", create_time: 1_796_000_000, view_count: 900, like_count: 30, comment_count: 2, share_count: 1, share_url: "https://tiktok.com/v1" }] }, error: ok } }),
    });
    const r = await tiktokPosts("token");
    expect(r).toMatchObject({ name: "Relay", followers: 42, missing: [] });
    expect(r.posts[0]).toEqual({ id: "v1", caption: "Hook", at: new Date(1_796_000_000_000).toISOString(), url: "https://tiktok.com/v1", cover: undefined, views: 900, likes: 30, comments: 2, shares: 1 });
  });

  it("reports scopes the login didn't grant instead of failing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const denied = () => ({ status: 401, body: { error: { code: "scope_not_authorized", message: "no scope" } } });
    fakeTikTok({ "/user/info/": denied, "/video/list/": denied });
    const r = await tiktokPosts("token");
    expect(r.missing.sort()).toEqual(["user.info.stats", "video.list"]);
    expect(r.posts).toEqual([]);
  });

  it("still fails on an expired login", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const expired = () => ({ status: 401, body: { error: { code: "access_token_invalid", message: "expired" } } });
    fakeTikTok({ "/user/info/": expired, "/video/list/": expired });
    await expect(tiktokPosts("token")).rejects.toThrow(/expired/);
  });
});
