import "server-only";
import { randomBytes } from "node:crypto";
import { list, put } from "@vercel/blob";
import { generateText, Output } from "ai";
import sharp from "sharp";
import { z } from "zod";
import { brandBrief } from "@/lib/agent/instructions";
import { CALL, modelFor } from "@/lib/agent/models";
import type { ProjectContext } from "@/lib/agent/schemas";
import { env } from "@/lib/env";
import { RelayError } from "@/lib/errors";
import { generateImage } from "@/lib/media/meta-media";
import { speak, voiceAvailable } from "@/lib/media/voice";
import { pause } from "@/lib/async";
import { screenshotPage } from "@/lib/research/jina";
import { HEIGHT, MOVES, storyPath, storySchema, timeline, WIDTH, type Story } from "./story";

/**
 * Make a story: Ember writes the storyboard, Muse Image draws each scene, ElevenLabs reads the
 * voiceover with word timings. Everything is stored in Vercel Blob under stories/<id>/; the
 * browser turns it into an MP4 (see lib/client/render-reel.ts).
 */

const board = z.object({
  title: z.string().max(80).describe("Working title, under 8 words"),
  caption: z.string().max(1000).describe("The post caption in the brand's voice: a hook line, one line of value, 2-4 niche hashtags"),
  voiceover: z.string().max(400).describe("What the narrator says, 25-40 words, conversational, first line is the hook, last line names the product. Spell numbers as a person would say them."),
  cta: z.string().max(40).describe("End-card call to action, 2-5 words, e.g. 'Book your first call free'"),
  accent: z.string().describe("One vivid accent colour that suits the brand, as #RRGGBB"),
  scenes: z
    .array(
      z.object({
        imagePrompt: z.string().max(900).describe("The scene as a photograph: subject, setting, light, lens. Vertical. No text, logos, screens with words, or UI copy."),
        text: z.string().max(60).describe("On-screen text for this scene, 2-7 words. Scene 1's is the hook headline."),
        move: z.enum(MOVES).describe("Camera move: in (push in), out (pull back), left or right (slow pan)"),
      }),
    )
    .min(3)
    .max(4),
});

const newId = () => `st_${randomBytes(16).toString("base64url").replace(/[-_]/g, "").slice(0, 22)}`;
const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");

function requireBlob() {
  if (!env.blobToken) throw new RelayError("not_configured", "Video storage isn't set up on this server (no Vercel Blob token).", { retryable: false });
}

export async function makeStory(o: { idea: string; seconds: number; project: ProjectContext; onStep: (detail: string, progress: number) => void; signal?: AbortSignal }): Promise<Story> {
  requireBlob();
  const { output: b } = await generateText({
    ...CALL,
    model: modelFor("subtask"),
    abortSignal: o.signal,
    output: Output.object({ schema: board }),
    system:
      `You direct short vertical social videos for this brand.\n${brandBrief(o.project)}\n` +
      "The video is 3-4 photographic scenes with a slow camera move each, a narrator, and captions. " +
      "Earn attention in the first second. Real, specific scenes; no stock-photo clichés; people and places, not dashboards. " +
      `The video ends on a card showing the real ${o.project.name} website, so the voiceover's last line names ${o.project.name} and says what to do next.`,
    prompt: `Idea: ${o.idea}\nTarget length: about ${o.seconds} seconds.`,
  });

  const id = newId();
  o.onStep(`Drawing ${b.scenes.length} scenes`, 0.2);
  let drawn = 0;
  const [images, voice, site] = await Promise.all([
    Promise.all(
      b.scenes.map(async (s, i) => {
        const png = await generateImage(`${s.imagePrompt}\nPhotorealistic, vertical 9:16 composition, no text anywhere.`, { size: "768x1344", signal: o.signal });
        const jpg = await sharp(png).resize(WIDTH, HEIGHT, { fit: "cover" }).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
        const { url } = await put(storyPath.scene(id, i), jpg, { access: "public", contentType: "image/jpeg", addRandomSuffix: false });
        o.onStep(`Drew scene ${++drawn} of ${b.scenes.length}`, 0.2 + (drawn / b.scenes.length) * 0.6);
        return url;
      }),
    ),
    voiceAvailable()
      ? speak(b.voiceover, o.signal).then(
          async (v) => ({ url: (await put(storyPath.voice(id), Buffer.from(v.audio), { access: "public", contentType: "audio/mpeg", addRandomSuffix: false })).url, words: v.words }),
          (e) => {
            if (o.signal?.aborted) throw e;
            console.warn("[relay] voiceover failed; making the video without it", e);
            return undefined;
          },
        )
      : Promise.resolve(undefined),
    siteShot(id, o.project.url, o.signal),
  ]);

  const per = Math.max(2.5, Math.min(5, o.seconds / b.scenes.length));
  const story = storySchema.parse({
    id,
    title: b.title,
    caption: b.caption,
    brand: { name: o.project.name, url: o.project.url ? host(o.project.url) : undefined, accent: /^#[0-9a-fA-F]{6}$/.test(b.accent) ? b.accent : "#FFD84D" },
    cta: b.cta,
    scenes: b.scenes.map((s, i) => ({ image: images[i], text: s.text, seconds: per, move: s.move })),
    voice,
    site: site ? { image: site } : undefined,
    createdAt: new Date().toISOString(),
  } satisfies Story);
  await put(storyPath.json(id), JSON.stringify(story), { access: "public", contentType: "application/json", addRandomSuffix: false });
  o.onStep("Storyboard ready", 0.9);
  return story;
}

/** The top of the product's site, cropped for the end card's browser window and stored with the story. */
async function siteShot(id: string, url: string | undefined, signal?: AbortSignal): Promise<string | undefined> {
  if (!url) return undefined;
  let target: URL;
  try {
    target = new URL(/^https?:\/\//.test(url) ? url : `https://${url}`);
  } catch {
    return undefined;
  }
  const png = await screenshotPage(target, signal);
  if (!png) return undefined;
  try {
    const jpg = await sharp(png).resize({ width: 1200, withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
    return (await put(storyPath.site(id), jpg, { access: "public", contentType: "image/jpeg", addRandomSuffix: false })).url;
  } catch (e) {
    console.warn("[relay] couldn't store the site screenshot", e);
    return undefined;
  }
}

/** Find a blob by exact path (public URL), or null. */
async function findBlob(path: string) {
  const { blobs } = await list({ prefix: path, limit: 1 });
  return blobs[0]?.pathname === path ? blobs[0] : null;
}

export async function getStory(id: string): Promise<Story | null> {
  requireBlob();
  const b = await findBlob(storyPath.json(id));
  if (!b) return null;
  const res = await fetch(`${b.url}?v=${b.uploadedAt.getTime()}`, { cache: "no-store" });
  const parsed = storySchema.safeParse(await res.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

/** The story's MP4 (rendered and uploaded by the browser), if it exists yet. */
export async function reelUrl(id: string): Promise<string | null> {
  requireBlob();
  const b = await findBlob(storyPath.reel(id));
  return b ? `${b.url}?v=${b.uploadedAt.getTime()}` : null;
}

/** Wait (up to `maxMs`) for the browser to finish the MP4. Used when the agent reviews or posts right after making. */
export async function waitForReel(id: string, o: { maxMs: number; signal?: AbortSignal; onWait?: () => void }): Promise<string> {
  const until = Date.now() + o.maxMs;
  for (let first = true; ; first = false) {
    const url = await reelUrl(id);
    if (url) return url;
    if (first && !(await getStory(id))) throw new RelayError("bad_request", "That video doesn't exist (or has expired).", { retryable: false });
    if (Date.now() > until) throw new RelayError("bad_request", "The video is still being rendered in your browser. Keep Relay open; try again in a moment.", { retryable: true });
    o.onWait?.();
    await pause(3000, o.signal);
  }
}

export const storySeconds = (s: Story) => Math.round(timeline(s).seconds);
