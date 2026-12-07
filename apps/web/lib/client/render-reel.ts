"use client";

import type { Story } from "@relay/shared/story";
import { FPS, HEIGHT, storyPath, timeline, WIDTH } from "@relay/shared/story";

/**
 * Turn a story into an MP4 in this browser (Remotion's web renderer, WebCodecs) and upload it to
 * the story's place in Vercel Blob, where the server picks it up for review and posting.
 * One render at a time; every card showing the same story shares its progress.
 */

type State = { phase: "queued" | "rendering" | "uploading" | "done" | "error"; progress: number; url?: string; error?: string };
const states = new Map<string, State>();
const listeners = new Map<string, Set<() => void>>();
let queue: Promise<unknown> = Promise.resolve();

function set(id: string, s: State) {
  states.set(id, s);
  listeners.get(id)?.forEach((fn) => fn());
}

export function reelState(id: string): State | undefined {
  return states.get(id);
}

export function subscribeReel(id: string, fn: () => void) {
  let set = listeners.get(id);
  if (!set) listeners.set(id, (set = new Set()));
  set.add(fn);
  return () => void set.delete(fn);
}

/** Can this browser render video? (WebCodecs H.264 encoding; Chrome, Edge, Safari 17+, Firefox 130+.) */
export async function canRenderHere() {
  if (typeof window === "undefined" || typeof VideoEncoder === "undefined") return false;
  try {
    const { canRenderMediaOnWeb } = await import("@remotion/web-renderer");
    const r = await canRenderMediaOnWeb({ container: "mp4", videoCodec: "h264", width: WIDTH, height: HEIGHT });
    return r.canRender;
  } catch {
    return false;
  }
}

/** Render and upload once per story per page; later calls get the same promise. */
export function ensureReel(story: Story): void {
  const cur = states.get(story.id);
  if (cur && cur.phase !== "error") return;
  set(story.id, { phase: "queued", progress: 0 });
  queue = queue.then(() => run(story)).catch(() => {});
}

async function run(story: Story) {
  try {
    if (!(await canRenderHere())) throw new Error("This browser can't render video. Open Relay in a recent Chrome, Edge or Safari to finish it.");
    set(story.id, { phase: "rendering", progress: 0 });
    const [{ renderMediaOnWeb }, { Reel }, { upload }] = await Promise.all([import("@remotion/web-renderer"), import("@/components/reel/Reel"), import("@vercel/blob/client")]);
    const t = timeline(story);
    const result = await renderMediaOnWeb({
      composition: { id: "reel", component: Reel, width: WIDTH, height: HEIGHT, fps: FPS, durationInFrames: t.total, defaultProps: { story } },
      inputProps: { story },
      container: "mp4",
      videoCodec: "h264",
      videoBitrate: "high",
      onProgress: (p) => set(story.id, { phase: "rendering", progress: Math.round(p.progress * 100) }),
    });
    const blob = await result.getBlob();
    set(story.id, { phase: "uploading", progress: 100 });
    const up = await upload(storyPath.reel(story.id), blob, {
      access: "public",
      handleUploadUrl: "/api/media/upload",
      contentType: "video/mp4",
      multipart: blob.size > 8 * 1024 * 1024,
    });
    set(story.id, { phase: "done", progress: 100, url: `${up.url}?v=${Date.now()}` });
  } catch (e) {
    console.error("[relay] reel render failed", e);
    set(story.id, { phase: "error", progress: 0, error: e instanceof Error && e.message ? e.message.replace(/^Vercel Blob: /, "") : "Couldn't render the video." });
  }
}
