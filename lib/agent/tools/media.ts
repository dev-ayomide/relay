import "server-only";
import { generateText, Output, tool } from "ai";
import { z } from "zod";
import { canvasNode, runOnNode } from "../canvas";
import { brandBrief } from "../instructions";
import { CALL, modelFor, sparkModelId } from "../models";
import { reviewSchema, type RenderedVideo, type Review } from "../schemas";
import type { ToolContext } from "./context";
import { RelayError } from "@/lib/errors";
import { isBlobVideoUrl } from "@/lib/media/uploads";
import { getRender, startAnimation, VIDEO_SIZE, waitForRender } from "@/lib/media/deapi";
import { generateImage, trackObject, watchVideo, type Tracking, type VideoSource } from "@/lib/media/meta-media";

/* ------------------------------------------------------------------ */
/* make_video                                                          */
/* ------------------------------------------------------------------ */

const shot = z.object({
  title: z.string().max(120).describe("Working title, under 8 words"),
  caption: z.string().max(1000).describe("The post caption in the brand's voice: a hook line, one line of value, 2-4 niche hashtags"),
  imagePrompt: z.string().max(1500).describe("The opening frame as a photograph: subject, setting, light, lens. Vertical 9:16. No text, logos or UI copy in the image."),
  motionPrompt: z.string().max(800).describe("What moves during the shot: one continuous camera move and subject motion. No cuts."),
});

/** How long the tool waits for a render before handing back a job id the browser keeps checking. */
const RENDER_WAIT_MS = 150_000;

export const makeVideo = ({ writer, project }: ToolContext) =>
  tool({
    description:
      "Make a short vertical video (one continuous shot, 3-10 s) from an idea: writes the shot and caption, draws the first frame, " +
      "then animates it. Takes about a minute and a half. Returns a jobId: pass it to publish or critique_video.",
    inputSchema: z.object({
      idea: z.string().max(500).describe("The hook or idea the video is built on"),
      seconds: z.number().int().min(3).max(10).default(5),
    }),
    execute: async ({ idea, seconds }, { toolCallId, abortSignal }) => {
      const node = canvasNode(writer, { action: "create", title: "Make a video", call: toolCallId });
      node.start("Writing the shot");

      return runOnNode(node, async (): Promise<RenderedVideo & { summary: string }> => {
        const { output: s } = await generateText({
          ...CALL,
          model: modelFor("subtask"),
          abortSignal,
          output: Output.object({ schema: shot }),
          system: `You direct short vertical social videos for this brand.\n${brandBrief(project)}\nOne shot that earns attention in the first second. Real, specific scenes; no stock-photo clichés.`,
          prompt: `Idea: ${idea}\nLength: ${seconds} seconds.`,
        });

        node.step("Drawing the first frame", 0.15);
        const frame = await generateImage(`${s.imagePrompt}\nPhotorealistic, vertical 9:16 composition, no text.`, { size: `${VIDEO_SIZE.width}x${VIDEO_SIZE.height}`, signal: abortSignal });

        node.step("Starting the render", 0.3);
        const jobId = await startAnimation({ image: frame, prompt: s.motionPrompt, seconds, signal: abortSignal });
        const job = await waitForRender(jobId, { maxMs: RENDER_WAIT_MS, signal: abortSignal, onProgress: (pct) => node.step(`Rendering ${seconds}s · ${pct}%`, 0.3 + (pct / 100) * 0.65) });

        if (job.status === "error") throw new RelayError("upstream", `The render failed (${job.error}).`, { retryable: job.retryable ?? true });
        const status = job.status === "done" ? "done" : "rendering";
        node.done(status === "done" ? `${s.title} · 0:${String(seconds).padStart(2, "0")}` : "Still rendering", { video: { jobId } });
        return {
          summary: status === "done" ? `Made "${s.title}" (${seconds}s, 9:16). Caption drafted.` : `"${s.title}" is still rendering; it will appear when ready.`,
          jobId,
          title: s.title,
          caption: s.caption,
          seconds,
          status,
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

const FPS = 24;

function measurements(t: Tracking): Review["tracking"] {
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
        if (jobId) {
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
          .then(measurements)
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
