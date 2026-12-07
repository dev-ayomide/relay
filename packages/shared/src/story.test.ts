import { describe, expect, it } from "vitest";
import { captionChunks, FPS, isReelPath, isStoryId, storySchema, timeline, type Story } from "./story";

const ID = "st_abcdefghijklmnop1234";
const scene = (seconds: number) => ({ image: "https://x.public.blob.vercel-storage.com/a.jpg", text: "Hook", seconds, move: "in" as const });
const story = (o: Partial<Story> = {}): Story => ({
  id: ID,
  title: "T",
  caption: "C",
  brand: { name: "Tempo", url: "tempo.so", accent: "#FFD84D" },
  cta: "Try it",
  scenes: [scene(3), scene(3), scene(3)],
  createdAt: "2026-12-06T00:00:00Z",
  ...o,
});
const words = (end: number) => [
  { text: "One", start: 0, end: 0.4 },
  { text: "last", start: end - 0.4, end },
];

describe("timeline", () => {
  it("adds scenes and the end card, minus the crossfades", () => {
    const t = timeline(story());
    expect(t.frames).toEqual([90, 90, 90]);
    expect(t.end).toBe(Math.round(2.4 * FPS));
    // 3 scenes (270) + end card (72) − one 12-frame fade per scene transition (3)
    expect(t.total).toBe(270 + 72 - 36);
    expect(t.seconds).toBeCloseTo(t.total / FPS);
  });

  it("stretches the scenes to cover a voiceover longer than them", () => {
    const t = timeline(story({ voice: { url: "https://x/v.mp3", words: words(14) } }));
    const scenesWithoutFades = t.frames.reduce((a, b) => a + b, 0) - t.fade * (t.frames.length - 1);
    expect(scenesWithoutFades).toBeGreaterThanOrEqual(Math.ceil(14.5 * FPS));
    // Proportions are kept: equal scenes stay equal.
    expect(new Set(t.frames).size).toBe(1);
  });

  it("leaves scenes alone when the voice is shorter", () => {
    expect(timeline(story({ voice: { url: "https://x/v.mp3", words: words(4) } })).frames).toEqual([90, 90, 90]);
  });

  it("holds the end card longer when it shows the product's site", () => {
    const plain = timeline(story());
    const site = timeline(story({ site: { image: "https://x/site.jpg" } }));
    expect(site.end).toBeGreaterThan(plain.end);
    expect(site.total - plain.total).toBe(site.end - plain.end);
  });
});

describe("captionChunks", () => {
  const w = (text: string, start: number) => ({ text, start, end: start + 0.3 });

  it("groups up to three words and breaks after punctuation", () => {
    const chunks = captionChunks([w("Stop", 0), w("the", 0.3), w("email", 0.6), w("ping-pong.", 0.9), w("Send", 1.4), w("one", 1.7), w("link", 2)]);
    expect(chunks.map((c) => c.words.map((x) => x.text).join(" "))).toEqual(["Stop the email", "ping-pong.", "Send one link"]);
    expect(chunks[1]).toMatchObject({ start: 0.9, end: 1.2 });
  });

  it("returns nothing for no words", () => {
    expect(captionChunks([])).toEqual([]);
  });
});

describe("ids and paths", () => {
  it("accepts only story ids and reel paths it made", () => {
    expect(isStoryId(ID)).toBe(true);
    expect(isStoryId("st_short")).toBe(false);
    expect(isStoryId("8f1c7e9a-1234-4bcd-9f00-1234567890ab")).toBe(false);
    expect(isReelPath(`stories/${ID}/reel.mp4`)).toBe(true);
    expect(isReelPath(`stories/${ID}/story.json`)).toBe(false);
    expect(isReelPath(`stories/../${ID}/reel.mp4`)).toBe(false);
    expect(isReelPath(`uploads/${ID}/reel.mp4`)).toBe(false);
  });

  it("validates a stored story", () => {
    expect(storySchema.safeParse(story()).success).toBe(true);
    expect(storySchema.safeParse(story({ brand: { name: "x", accent: "yellow" } })).success).toBe(false);
    expect(storySchema.safeParse(story({ scenes: [] })).success).toBe(false);
    expect(storySchema.safeParse(story({ scenes: [scene(30)] })).success).toBe(false);
  });
});
