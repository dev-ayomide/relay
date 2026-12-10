import { describe, expect, it } from "vitest";
import type { Asset } from "@relay/shared/schemas";
import { isBlobAssetUrl, isOwnImageUrl } from "@relay/shared/uploads";
import { pickPages, rank } from "./service";

const asset = (o: Partial<Asset>): Asset => ({ id: "a", kind: "photo", source: "made", url: "https://x.public.blob.vercel-storage.com/assets/a.jpg", title: "", description: "", createdAt: "2026-12-01T00:00:00.000Z", ...o });

describe("find_assets", () => {
  it("picks the site's own product pages, best first, and skips blog, legal and other hosts", () => {
    const md = [
      "[Pricing](/pricing)",
      "[Blog](/blog/why-focus)",
      "[Features](https://www.tempo.so/features)",
      "[Privacy](/privacy)",
      "[Twitter](https://x.com/tempo)",
      "[Features again](/features/)",
      "[Download the app](/download)",
    ].join(" ");
    const pages = pickPages(md, new URL("https://tempo.so/"));
    expect(pages.map((p) => p.url.href)).toEqual(["https://tempo.so/", "https://www.tempo.so/features", "https://tempo.so/pricing"]);
    expect(pages[1].label).toBe("Features");
  });

  it("ranks matches first, then the user's uploads, site screenshots, and made work, newest first", () => {
    const list = [
      asset({ id: "made", source: "made", title: "Lunch first carousel" }),
      asset({ id: "site", source: "site", title: "tempo.so: Pricing", kind: "screenshot" }),
      asset({ id: "old-upload", source: "upload", title: "Desk photo", createdAt: "2026-11-01T00:00:00.000Z" }),
      asset({ id: "new-upload", source: "upload", title: "Phone on desk" }),
    ];
    expect(rank(list).map((a) => a.id)).toEqual(["new-upload", "old-upload", "site", "made"]);
    expect(rank(list, "the pricing page")[0].id).toBe("site");
    expect(rank(list, "phones")[0].id).toBe("new-upload");
  });

  it("only reads pictures from our own store", () => {
    expect(isBlobAssetUrl("https://abc123.public.blob.vercel-storage.com/assets/shot-Xy12.png")).toBe(true);
    expect(isBlobAssetUrl("https://abc123.public.blob.vercel-storage.com/uploads/clip.mp4")).toBe(false);
    expect(isOwnImageUrl("https://abc123.public.blob.vercel-storage.com/media/ms_1/slide-1.jpg")).toBe(true);
    expect(isOwnImageUrl("https://evil.example/assets/a.jpg")).toBe(false);
    expect(isOwnImageUrl("https://abc123.public.blob.vercel-storage.com.evil.example/assets/a.jpg")).toBe(false);
  });
});

describe("blank screenshots", () => {
  it("tells a page caught before it drew from a real one", async () => {
    const { default: sharp } = await import("sharp");
    const { isBlank } = await import("@/integrations/research/jina");
    const flat = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#f8faf6" } }).png().toBuffer();
    const drawn = await sharp(flat)
      .composite([{ input: Buffer.from('<svg width="64" height="48"><rect x="8" y="8" width="40" height="12" fill="#111"/></svg>') }])
      .png()
      .toBuffer();
    expect(await isBlank(flat)).toBe(true);
    expect(await isBlank(drawn)).toBe(false);
  });
});
