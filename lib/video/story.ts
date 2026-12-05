import { z } from "zod";

/**
 * A Relay video as data: still scenes with a camera move, on-screen text, an optional voiceover
 * with word timings, and an end card. The browser plays it live (Remotion Player) and renders it
 * to MP4 (Remotion web renderer); nothing here runs a server-side renderer.
 */

export const FPS = 30;
export const WIDTH = 720;
export const HEIGHT = 1280;
const FADE = 12; // frames of crossfade between scenes
const END_SECONDS = 2.4;
const SITE_END_SECONDS = 3.6; // longer when the end card shows the real site

export const STORY_ID = /^st_[A-Za-z0-9]{16,32}$/;
export const isStoryId = (id: string) => STORY_ID.test(id);

export const MOVES = ["in", "out", "left", "right"] as const;

export const storySchema = z.object({
  id: z.string().regex(STORY_ID),
  title: z.string().max(120),
  caption: z.string().max(2200),
  brand: z.object({ name: z.string().max(80), url: z.string().max(120).optional(), accent: z.string().regex(/^#[0-9a-fA-F]{6}$/) }),
  cta: z.string().max(60),
  scenes: z
    .array(z.object({ image: z.string().url(), text: z.string().max(80), seconds: z.number().min(1.5).max(8), move: z.enum(MOVES) }))
    .min(1)
    .max(6),
  voice: z
    .object({ url: z.string().url(), words: z.array(z.object({ text: z.string(), start: z.number(), end: z.number() })).max(200) })
    .optional(),
  /** A screenshot of the product's site, shown in a browser window on the end card. */
  site: z.object({ image: z.string().url() }).optional(),
  createdAt: z.string(),
});
export type Story = z.infer<typeof storySchema>;

/** Frames per scene (stretched to cover the voiceover), the end card, and the total. */
export function timeline(story: Story) {
  let frames = story.scenes.map((s) => Math.round(s.seconds * FPS));
  const voiceEnd = story.voice?.words.at(-1)?.end ?? 0;
  const need = Math.ceil((voiceEnd + 0.5) * FPS) + FADE * (frames.length - 1);
  const have = frames.reduce((a, b) => a + b, 0);
  if (need > have) frames = frames.map((f) => Math.ceil((f * need) / have));
  const end = Math.round((story.site ? SITE_END_SECONDS : END_SECONDS) * FPS);
  const total = frames.reduce((a, b) => a + b, 0) + end - FADE * frames.length;
  return { frames, end, fade: FADE, total, seconds: total / FPS };
}

/** Caption chunks of up to 3 words, timed to the voiceover. */
export function captionChunks(words: { text: string; start: number; end: number }[], max = 3) {
  const out: { words: typeof words; start: number; end: number }[] = [];
  let cur: typeof words = [];
  for (const w of words) {
    cur.push(w);
    if (cur.length >= max || /[.!?,;:]$/.test(w.text)) {
      out.push({ words: cur, start: cur[0].start, end: cur.at(-1)!.end });
      cur = [];
    }
  }
  if (cur.length) out.push({ words: cur, start: cur[0].start, end: cur.at(-1)!.end });
  return out;
}

/** Blob paths for a story's files. */
export const storyPath = {
  json: (id: string) => `stories/${id}/story.json`,
  scene: (id: string, i: number) => `stories/${id}/scene-${i}.jpg`,
  voice: (id: string) => `stories/${id}/voice.mp3`,
  site: (id: string) => `stories/${id}/site.jpg`,
  reel: (id: string) => `stories/${id}/reel.mp4`,
};
export const isReelPath = (p: string) => /^stories\/st_[A-Za-z0-9]{16,32}\/reel\.mp4$/.test(p);
