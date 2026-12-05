import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { canvasNode, runOnNode } from "../canvas";
import { sparkModelId } from "../models";
import { reviewSchema, type RenderedVideo, type Review } from "../schemas";
import type { ToolContext } from "./context";
import { RelayError } from "@/lib/errors";
import { isBlobVideoUrl } from "@/lib/media/uploads";
import { getRender } from "@/lib/media/deapi";
import { makeStory, storySeconds, waitForReel } from "@/lib/video/make-story";
import { isStoryId } from "@/lib/video/story";
import { trackObject, watchVideo, type Tracking, type VideoSource } from "@/lib/media/meta-media";

/* ------------------------------------------------------------------ */
/* make_video                                                          */
/* ------------------------------------------------------------------ */

export const makeVideo = ({ writer, project }: ToolContext) =>
  tool({
    description:
      "Make a short vertical video (9:16, 10-20 s) from an idea: writes a 3-4 scene storyboard, draws each scene, records a voiceover " +
      "with word-timed captions, and ends on a branded card. Takes about 30 seconds. Returns a jobId: pass it to publish or critique_video.",
    inputSchema: z.object({
      idea: z.string().max(500).describe("The hook or idea the video is built on"),
      seconds: z.number().int().min(8).max(25).default(14),
    }),
    execute: async ({ idea, seconds }, { toolCallId, abortSignal }) => {
      const node = canvasNode(writer, { action: "create", title: "Make a video", call: toolCallId });
      node.start("Writing the storyboard");

      return runOnNode(node, async (): Promise<RenderedVideo & { summary: string }> => {
        const story = await makeStory({ idea, seconds, project, signal: abortSignal, onStep: node.step });
        const length = storySeconds(story);
        node.done(`${story.title} · 0:${String(length).padStart(2, "0")}`, { video: { jobId: story.id } });
        return {
          summary: `Made "${story.title}" (${length}s, ${story.scenes.length} scenes${story.voice ? ", voiceover and captions" : ", captions"}). Caption drafted. The MP4 finishes rendering in the user's browser in under a minute.`,
          jobId: story.id,
          title: story.title,
          caption: story.caption,
          seconds: length,
          status: "done",
        };
      });
    },
  });

/* ------------------------------------------------------------------ */
/* critique_video                                                      */
/* ------------------------------------------------------------------ */

/** What Spark returns. JSON Schema (strict) because this call goes to the Responses API directly. */
const SPARK_REVIEW = {
  type: "object",
  additionalProperties: false,
  required: ["score", "summary", "rubric", "fixes"],
  properties: {
    score: { type: "integer", description: "0-100 overall" },
    summary: { type: "string", description: "Two sentences: the verdict and the single most valuable change" },
    rubric: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "score", "note"],
        properties: { label: { type: "string" }, score: { type: "integer", description: "0-100, same scale as the overall score" }, note: { type: "string", description: "One concrete sentence" } },
      },
    },
    fixes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["at", "kind", "text"],
        properties: { at: { type: "number", description: "Seconds into the video" }, kind: { type: "string", enum: ["fix", "keep", "try"] }, text: { type: "string" } },
      },
    },
  },
} as const;

/** Frames per second of the source, for turning SAM's frame numbers into seconds. */
const fpsOf = (source: Review["source"]) => (source.kind === "render" && !isStoryId(source.id) ? 24 : 30);

function measurements(t: Tracking, FPS: number): Review["tracking"] {
  return {
    concept: t.concept,
    firstSeenSec: t.firstFrame === null ? null : Math.round((t.firstFrame / FPS) * 10) / 10,
    onScreenPct: t.frames ? Math.round((t.seenFrames / t.frames) * 100) : 0,
    sizePct: Math.round(t.avgArea * 100),
  };
}

/**
 * Models sometimes score rubric lines out of 10 even when asked for 100. If every line is 10 or
 * under while the overall score isn't, treat the lines as out of 10.
 */
export function normalizeScores<T extends { score: number; rubric: { score: number }[] }>(r: T): T {
  const lines = r.rubric.map((x) => x.score);
  const outOfTen = lines.length > 0 && Math.max(...lines) <= 10 && r.score > 10;
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  return { ...r, score: clamp(r.score), rubric: r.rubric.map((x) => ({ ...x, score: clamp(outOfTen ? x.score * 10 : x.score) })) };
}

export const critiqueVideo = ({ writer, project }: ToolContext) =>
  tool({
    description:
      "Review a video like a short-form editor: hook, pacing, product visibility, captions/audio, call to action, with timestamped fixes. " +
      "Pass jobId for a video Relay made, or the videoUrl/fileId shown on a video the user attached. SAM 3.1 measures when and how big `subject` appears; Muse Spark judges.",
    inputSchema: z.object({
      jobId: z.string().optional().describe("A video Relay made (make_video's jobId)"),
      videoUrl: z.string().optional().describe("An attached video's URL, from the user's attachment (videoUrl: https://…)"),
      fileId: z.string().optional().describe("An attached video's id, from the user's attachment (starts with 'file-')"),
      name: z.string().max(120).optional().describe("The attachment's file name, if any"),
      subject: z.string().max(40).describe("A short noun phrase for the product or key object to track, e.g. 'phone' or 'coffee bag'"),
    }),
    execute: async ({ jobId, videoUrl, fileId, name, subject }, { toolCallId, abortSignal }) => {
      const node = canvasNode(writer, { action: "critique", title: "Review the video", call: toolCallId });
      node.start("Getting the video");

      return runOnNode(node, async (): Promise<Review> => {
        let video: VideoSource;
        let source: Review["source"];
        if (jobId && isStoryId(jobId)) {
          video = { url: await waitForReel(jobId, { maxMs: 90_000, signal: abortSignal, onWait: () => node.step("Waiting for the MP4 from your browser", 0.15) }) };
          source = { kind: "render", id: jobId, name: name ?? "Relay's video" };
        } else if (jobId) {
          const job = await getRender(jobId, abortSignal);
          if (!job.url) throw new RelayError("bad_request", job.status === "error" ? "That video failed to render." : "That video is still rendering. Try again in a moment.", { retryable: job.status !== "error" });
          video = { url: job.url };
          source = { kind: "render", id: jobId, name: name ?? "Relay's video" };
        } else if (videoUrl && isBlobVideoUrl(videoUrl)) {
          video = { url: videoUrl };
          source = { kind: "upload", id: videoUrl, name: name ?? "Your video" };
        } else if (fileId && /^file-[\w-]+$/.test(fileId)) {
          video = { fileId };
          source = { kind: "upload", id: fileId, name: name ?? "Your video" };
        } else {
          throw new RelayError("bad_request", "There's no video to review. Attach one, or make one first.", { retryable: false });
        }

        // Measure first, so the critique can't contradict what's actually on screen.
        node.step(`Tracking "${subject}" frame by frame`, 0.25);
        const tracking = await trackObject({ video, concept: subject, signal: abortSignal })
          .then((t) => measurements(t, fpsOf(source)))
          .catch((e) => {
            if (abortSignal?.aborted) throw e;
            console.warn("[relay] SAM tracking failed; reviewing without it", e);
            return undefined;
          });

        node.step("Watching it like a viewer", 0.6);
        const facts = tracking
          ? `Measured by object tracking: "${tracking.concept}" ${tracking.firstSeenSec === null ? "never appears" : `first appears at ${tracking.firstSeenSec}s, is on screen ${tracking.onScreenPct}% of the time and fills ${tracking.sizePct}% of the frame on average`}. Treat these numbers as fact.`
          : "";
        const raw = await watchVideo<Omit<Review, "source" | "tracking">>({
          video,
          model: sparkModelId(),
          signal: abortSignal,
          schema: SPARK_REVIEW,
          prompt:
            `You're a short-form video editor reviewing this for ${project.name} (${project.tagline}). ${facts}\n` +
            "Score 0-100, and score every rubric line 0-100 too. Rubric, in this order: Hook (0-2s), Pacing, Product visibility, Captions & audio, Call to action. " +
            "Give 3-5 timestamped fixes (kind: fix, keep or try). Be specific to what you see and hear; no generic advice.",
        });

        const review = reviewSchema.parse({ ...normalizeScores(raw), source, tracking });
        const weakest = review.rubric.reduce<(typeof review.rubric)[number] | undefined>((w, r) => (!w || r.score < w.score ? r : w), undefined);
        node.done(`${Math.round(review.score)}/100${weakest ? ` · weakest: ${weakest.label}` : ""}`, {
          review: { score: review.score, rubric: review.rubric.slice(0, 4).map(({ label, score }) => ({ label, score })) },
        });
        return review;
      });
    },
  });
