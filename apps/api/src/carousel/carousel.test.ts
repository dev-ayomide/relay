import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { accentFor } from "./make-carousel";
import { fit, layout, onAccent, renderSlide, SLIDE } from "./slides";
import { publishFacebookPhotos, publishInstagramPhotos } from "@/integrations/social/meta";

describe("slides", () => {
  it("draws a 4:5 PNG with the bundled fonts", async () => {
    const png = await renderSlide({ text: "The timer rang. The bug didn't.", index: 0, total: 5, brand: "Tempo", accent: "#5B5BF6" });
    const meta = await sharp(png).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["png", SLIDE.width, SLIDE.height]);
  });

  it("picks a layout per slide: cover, body, closing card, photo", () => {
    const base = { text: "x", total: 4, brand: "B", accent: "#5B5BF6" };
    const bg = (i: number, extra = {}) => (layout({ ...base, index: i, ...extra }).props.style as { background?: string }).background;
    expect(bg(0)).toBe("#5B5BF6");
    expect(bg(1)).toBe("#FAFAF7");
    expect(bg(3)).toBe("#0B0B0C");
    expect(bg(0, { photo: "data:image/jpeg;base64,AA==" })).toBe("#0B0B0C");
  });

  it("sets shorter text bigger, and text colour by the accent", () => {
    const steps: [number, number][] = [[20, 100], [60, 80], [200, 60]];
    expect([fit("short", steps), fit("a".repeat(40), steps), fit("a".repeat(500), steps)]).toEqual([100, 80, 60]);
    expect(onAccent("#FFB547")).toBe("#0B0B0C");
    expect(onAccent("#5B5BF6")).toBe("#FFFFFF");
  });

  it("keeps one accent per project", () => {
    expect(accentFor("p1")).toBe(accentFor("p1"));
    expect(accentFor("p1")).toMatch(/^#[0-9A-F]{6}$/);
  });
});

describe("posting photos (Graph API faked; nothing is posted)", () => {
  afterEach(() => vi.unstubAllGlobals());

  function fakeGraph() {
    const calls: { path: string; params: Record<string, string> }[] = [];
    let n = 0;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const u = new URL(url);
      const params = Object.fromEntries(init?.body ? new URLSearchParams(String(init.body)) : u.searchParams);
      const path = u.pathname.replace(/^\/v[\d.]+\//, "");
      calls.push({ path, params });
      const body = path.endsWith("/media") || path.endsWith("/photos") || path.endsWith("/feed") || path.endsWith("/media_publish") ? { id: `id${++n}` } : params.fields === "status_code" ? { status_code: "FINISHED" } : { permalink: "https://instagram.com/p/x", permalink_url: "https://facebook.com/x" };
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    return calls;
  }
  const step = () => {};

  it("posts an Instagram carousel: a container per slide, one for the carousel, then publish", async () => {
    const calls = fakeGraph();
    const r = await publishInstagramPhotos({ userId: "u1", token: "t", images: ["https://b/1.jpg", "https://b/2.jpg"], caption: "Hi", onStep: step });
    const posts = calls.filter((c) => c.params.access_token && !c.params.fields);
    expect(posts.map((c) => c.path)).toEqual(["u1/media", "u1/media", "u1/media", "u1/media_publish"]);
    expect(posts[0].params).toMatchObject({ image_url: "https://b/1.jpg", is_carousel_item: "true" });
    expect(posts[2].params).toMatchObject({ media_type: "CAROUSEL", children: "id1,id2", caption: "Hi" });
    expect(r).toMatchObject({ status: "published", url: "https://instagram.com/p/x" });
  });

  it("posts a single Instagram image without a carousel", async () => {
    const calls = fakeGraph();
    await publishInstagramPhotos({ userId: "u1", token: "t", images: ["https://b/1.jpg"], caption: "Hi", onStep: step });
    expect(calls[0].params).toMatchObject({ image_url: "https://b/1.jpg", caption: "Hi" });
    expect(calls[0].params.media_type).toBeUndefined();
  });

  it("keeps a Facebook photo post unpublished when it's a draft", async () => {
    const calls = fakeGraph();
    const r = await publishFacebookPhotos({ pageId: "p1", token: "t", images: ["https://b/1.jpg", "https://b/2.jpg"], message: "Hi", draft: true, onStep: step });
    expect(calls.slice(0, 2).map((c) => c.params)).toEqual([expect.objectContaining({ url: "https://b/1.jpg", published: "false" }), expect.objectContaining({ url: "https://b/2.jpg", published: "false" })]);
    expect(calls[2]).toMatchObject({ path: "p1/feed", params: { message: "Hi", published: "false", "attached_media[0]": '{"media_fbid":"id1"}', "attached_media[1]": '{"media_fbid":"id2"}' } });
    expect(r.status).toBe("draft");
  });
});
