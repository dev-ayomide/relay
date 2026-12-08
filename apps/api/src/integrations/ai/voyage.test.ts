import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/env", () => ({ env: { voyageKey: "test-key", voyageUrl: "https://ai.mongodb.com" } }));
const { canEmbed, embed, resumeEmbedding } = await import("./voyage");

afterEach(() => {
  vi.unstubAllGlobals();
  resumeEmbedding();
});

describe("voyage", () => {
  it("returns one vector per text, in order", async () => {
    const fetch = vi.fn(async (_url: string) => Response.json({ data: [{ index: 1, embedding: [2] }, { index: 0, embedding: [1] }] }));
    vi.stubGlobal("fetch", fetch);
    expect(await embed(["a", "b"], "document")).toEqual([[1], [2]]);
    expect(fetch.mock.calls[0][0]).toBe("https://ai.mongodb.com/v1/embeddings");
  });

  it("stops asking for a minute after Voyage rate-limits us", async () => {
    const fetch = vi.fn(async () => new Response("slow down", { status: 429 }));
    vi.stubGlobal("fetch", fetch);
    expect(canEmbed()).toBe(true);
    await expect(embed(["a"], "query")).rejects.toThrow(/rate-limiting/);
    expect(canEmbed()).toBe(false);
    resumeEmbedding();
    expect(canEmbed()).toBe(true);
  });
});
