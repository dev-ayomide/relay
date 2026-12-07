import { describe, expect, it } from "vitest";
import { isBlobVideoUrl } from "./uploads";

describe("isBlobVideoUrl", () => {
  it("accepts uploads in a public Blob store", () => {
    expect(isBlobVideoUrl("https://abc123.public.blob.vercel-storage.com/uploads/demo-Xy12.mp4")).toBe(true);
  });
  it("rejects other hosts, paths and lookalikes", () => {
    for (const u of [
      "https://example.com/uploads/a.mp4",
      "http://abc123.public.blob.vercel-storage.com/uploads/a.mp4",
      "https://abc123.public.blob.vercel-storage.com/research/a.json",
      "https://abc123.public.blob.vercel-storage.com.evil.com/uploads/a.mp4",
      "https://abc123.public.blob.vercel-storage.com/uploads/../a.mp4?x=1",
    ])
      expect(isBlobVideoUrl(u), u).toBe(false);
  });
});
