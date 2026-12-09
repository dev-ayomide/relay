import { tool } from "ai";
import { z } from "zod";
import { canvasNode, runOnNode } from "../canvas";
import { sparkModelId } from "@/ai/models";
import { reviewSchema, type Draft, type Review } from "@relay/shared/schemas";
import type { MakeMediaOutput } from "@relay/shared/ui";
import { makeMediaSet } from "@/carousel/make-carousel";
import { ContentRepository } from "@/modules/content/repository";
import { draftContent, writeBrief } from "@/modules/content/service";
import { ask } from "./content";
import type { ToolContext } from "./context";
import { AppError } from "@/http/errors";
import { optional } from "@/utils/attempt";
import { isBlobVideoUrl } from "@relay/shared/uploads";
import { getRender } from "@/integrations/media/deapi";
import { makeStory, storySeconds, waitForReel } from "@/video/make-story";
import { isStoryId } from "@relay/shared/story";
import { trackObject, watchVideo, type Tracking, type VideoSource } from "@/integrations/media/meta-media";

/* ------------------------------------------------------------------ */
/* make_media                                                          */
/* ------------------------------------------------------------------ */

/** What a video is about, from a draft: the hook, then what each beat says. */
const ideaFrom = (d: Draft) => [d.hook, ...d.parts.map((p) => p.say || p.text)].join(" ").slice(0, 500);
const captionFrom = (d: Draft) => [d.caption, d.hashtags.map((h) => `#${h}`).join(" ")].filter(Boolean).join("\n\n");

export const makeMedia = ({ writer, project }: ToolContext) =>
  tool({
    description:
      "Make the finished media for a post. video: a short vertical video (storyboard, scene images, voiceover, captions, end card; about 30 seconds to make, and the MP4 finishes in the user's browser). " +
      "carousel: 3-10 finished slide images, made on the server. image: one finished image with the hook over a photo. " +
      "Pass `draft` (the id draft_content returned) to make the picked angle, or `angle` (0-2) for another one. Without a draft, give an idea: a carousel or image is then briefed and drafted first. " +
      "Returns a jobId for publish and review.",
    inputSchema: z.object({
      format: z.enum(["video", "carousel", "image"]).optional().describe("Defaults to the draft's format (a text post becomes an image)"),
      draft: z.string().max(120).optional().describe("The id draft_content returned"),
      angle: z.number().int().min(0).max(2).optional().describe("Which of the draft's angles, counting from 0. Defaults to the one it picked"),
      idea: z.string().max(500).optional().describe("The hook or idea, when there's no draft"),
      seconds: z.number().int().min(8).max(25).default(14).describe("Video only"),
    }),
    execute: async (input, { toolCallId, abortSignal }) => {
      const repo = new ContentRepository();
      const saved = input.draft ? await optional("Loading a draft", () => repo.draft(project.id, input.draft!)) : undefined;
      if (input.draft && !saved && !input.idea) throw new AppError("bad_request", "That draft wasn't found. Draft it again with draft_content, or give an idea.", { retryable: false });
      const format = input.format ?? (saved ? (saved.brief.format === "post" ? "image" : saved.brief.format) : "video");
      const node = canvasNode(writer, { action: "create", title: format === "video" ? "Make a video" : format === "carousel" ? "Make a carousel" : "Make an image", call: toolCallId });
      node.start(format === "video" ? "Writing the storyboard" : saved ? "Laying out the slides" : "Writing a brief first");

      return runOnNode(node, async (): Promise<MakeMediaOutput> => {
        let pick = saved ? saved.angles[input.angle ?? saved.chosen] ?? saved.angles[saved.chosen] : undefined;

        if (format === "video") {
          const idea = pick ? ideaFrom(pick) : input.idea;
          if (!idea) throw new AppError("bad_request", "Give an idea or a draft to make a video from.", { retryable: false });
          const story = await makeStory({ idea, seconds: input.seconds, project, signal: abortSignal, onStep: node.step });
          const length = storySeconds(story);
          node.done(`${story.title} · 0:${String(length).padStart(2, "0")}`, { video: { jobId: story.id } });
          return {
            kind: "video",
            summary: `Made "${story.title}" (${length}s, ${story.scenes.length} scenes${story.voice ? ", voiceover and captions" : ", captions"}). Caption drafted. The MP4 finishes rendering in the user's browser in under a minute.`,
            jobId: story.id,
            title: story.title,
            caption: pick ? captionFrom(pick) : story.caption,
            seconds: length,
            status: "done",
          };
        }

        if (!pick) {
          if (!input.idea) throw new AppError("bad_request", "Give an idea or a draft to make it from.", { retryable: false });
          const a = ask(abortSignal);
          const b = await writeBrief(a, project, { topic: input.idea, format: format === "carousel" ? "carousel" : "post" });
          const recent = (await optional("Reading recent posts", () => repo.recentWords(project.id))) ?? [];
          const r = await draftContent(a, { brief: b, project, recent, onStep: (line) => node.step(line) });
          pick = r.angles[r.chosen];
        }

        const set = await makeMediaSet({
          kind: format,
          texts: format === "image" ? [pick.hook] : pick.parts.map((p) => p.text),
          title: pick.angle,
          caption: captionFrom(pick),
          photo: pick.idea,
          project,
          onStep: node.step,
          signal: abortSignal,
        });
        node.done(`${set.slides.length} ${format === "image" ? "image" : `slide${set.slides.length > 1 ? "s" : ""}`} · 4:5 · ready to post`, { slides: set.slides.slice(0, 4).map((x) => x.url) });
        return {
          ...set,
          summary: format === "image" ? `Made the image for “${pick.angle}”.` : `Made a ${set.slides.length}-slide carousel for “${pick.angle}”, ready to post.`,
          jobId: set.id,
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
      jobId: z.string().optional().describe("A video Relay made (make_media's jobId)"),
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
          if (!job.url) throw new AppError("bad_request", job.status === "error" ? "That video failed to render." : "That video is still rendering. Try again in a moment.", { retryable: job.status !== "error" });
          video = { url: job.url };
          source = { kind: "render", id: jobId, name: name ?? "Relay's video" };
        } else if (videoUrl && isBlobVideoUrl(videoUrl)) {
          video = { url: videoUrl };
          source = { kind: "upload", id: videoUrl, name: name ?? "Your video" };
        } else if (fileId && /^file-[\w-]+$/.test(fileId)) {
          video = { fileId };
          source = { kind: "upload", id: fileId, name: name ?? "Your video" };
        } else {
          throw new AppError("bad_request", "There's no video to review. Attach one, or make one first.");
        }

        // Measure first, so the critique can't contradict what's actually on screen.
        node.step(`Tracking "${subject}" frame by frame`, 0.25);
        const tracking = await optional("Object tracking", async () => measurements(await trackObject({ video, concept: subject, signal: abortSignal }), fpsOf(source)), abortSignal);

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
