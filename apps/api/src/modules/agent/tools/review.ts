import { tool } from "ai";
import { z } from "zod";
import { CONTENT_FORMAT, PLATFORM, isMediaSetId, reviewSchema, type Review } from "@relay/shared/schemas";
import { isStoryId } from "@relay/shared/story";
import { isBlobVideoUrl } from "@relay/shared/uploads";
import { sparkModelId } from "@/ai/models";
import { getMediaSet } from "@/carousel/make-carousel";
import { AppError } from "@/http/errors";
import { getRender } from "@/integrations/media/deapi";
import { trackObject, watchVideo, type Tracking, type VideoSource } from "@/integrations/media/meta-media";
import { ContentRepository } from "@/modules/content/repository";
import { fromSet, fromText, normalizeScores, reviewPiece, type Piece } from "@/modules/content/review";
import { optional } from "@/utils/attempt";
import { waitForReel } from "@/video/make-story";
import { canvasNode, runOnNode, type CanvasNode } from "../canvas";
import { ask } from "./content";
import type { ToolContext } from "./context";

/** What Spark returns for a video. JSON Schema (strict) because this call goes to the Responses API directly. */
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

async function reviewVideo(
  o: { video: VideoSource; source: Review["source"]; subject?: string; project: ToolContext["project"]; node: CanvasNode; signal?: AbortSignal },
): Promise<Review> {
  const { video, source, subject, project, node, signal } = o;
  // Measure first, so the critique can't contradict what's actually on screen.
  let tracking: Review["tracking"];
  if (subject) {
    node.step(`Tracking "${subject}" frame by frame`, 0.25);
    tracking = await optional("Object tracking", async () => measurements(await trackObject({ video, concept: subject, signal }), fpsOf(source)), signal);
  }
  node.step("Watching it like a viewer", 0.6);
  const facts = tracking
    ? `Measured by object tracking: "${tracking.concept}" ${tracking.firstSeenSec === null ? "never appears" : `first appears at ${tracking.firstSeenSec}s, is on screen ${tracking.onScreenPct}% of the time and fills ${tracking.sizePct}% of the frame on average`}. Treat these numbers as fact.`
    : "";
  const raw = await watchVideo<Omit<Review, "source" | "tracking">>({
    video,
    model: sparkModelId(),
    signal,
    schema: SPARK_REVIEW,
    prompt:
      `You're a short-form video editor reviewing this for ${project.name} (${project.tagline}). ${facts}\n` +
      "Score 0-100, and score every rubric line 0-100 too. Rubric, in this order: Hook (0-2s), Pacing, Product visibility, Captions & audio, Call to action. " +
      "Give 3-5 timestamped fixes (kind: fix, keep or try). Be specific to what you see and hear; no generic advice.",
  });
  return reviewSchema.parse({ ...normalizeScores(raw), source, tracking });
}

async function videoFrom(input: { jobId?: string; videoUrl?: string; fileId?: string; name?: string }, node: CanvasNode, signal?: AbortSignal) {
  const { jobId, videoUrl, fileId, name } = input;
  if (jobId && isStoryId(jobId)) {
    const url = await waitForReel(jobId, { maxMs: 90_000, signal, onWait: () => node.step("Waiting for the MP4 from your browser", 0.15) });
    return { video: { url }, source: { kind: "render" as const, id: jobId, name: name ?? "Relay's video" } };
  }
  if (jobId) {
    const job = await getRender(jobId, signal);
    if (!job.url) throw new AppError("bad_request", job.status === "error" ? "That video failed to render." : "That video is still rendering. Try again in a moment.", { retryable: job.status !== "error" });
    return { video: { url: job.url }, source: { kind: "render" as const, id: jobId, name: name ?? "Relay's video" } };
  }
  if (videoUrl && isBlobVideoUrl(videoUrl)) return { video: { url: videoUrl }, source: { kind: "upload" as const, id: videoUrl, name: name ?? "Your video" } };
  if (fileId && /^file-[\w-]+$/.test(fileId)) return { video: { fileId }, source: { kind: "upload" as const, id: fileId, name: name ?? "Your video" } };
  return null;
}

const NOTHING = "There's nothing to review. Attach a video, paste the post, or make or draft one first.";

export const reviewContent = ({ writer, project }: ToolContext) =>
  tool({
    description:
      "Review content before it's posted, like a tough editor, with a 0-100 score, a rubric and specific fixes. Works on: a video (make_media's jobId, or an attached video's videoUrl/fileId), " +
      "a carousel or image (make_media's jobId; the slides are looked at), a draft (draft_content's id, optionally `angle`), or text the user pasted (`text`). " +
      "Written content also goes through the checks in code (length, safe zones, brand rules, repeats, unsupported claims, voiceover on frame 1). " +
      "For a video, `subject` is a short noun phrase for the product to track frame by frame.",
    inputSchema: z.object({
      jobId: z.string().optional().describe("A video, carousel or image Relay made (make_media's jobId)"),
      videoUrl: z.string().optional().describe("An attached video's URL, from the user's attachment (videoUrl: https://…)"),
      fileId: z.string().optional().describe("An attached video's id, from the user's attachment (starts with 'file-')"),
      name: z.string().max(120).optional().describe("The attachment's file name, if any"),
      subject: z.string().max(40).optional().describe("Video only: the product or key object to track, e.g. 'phone' or 'coffee bag'"),
      draft: z.string().max(120).optional().describe("The id draft_content returned"),
      angle: z.number().int().min(0).max(2).optional().describe("Which of the draft's angles, counting from 0. Defaults to the one it picked"),
      text: z.string().max(4000).optional().describe("A post the user pasted, caption and hashtags included"),
      platform: PLATFORM.optional().describe("Where it will be posted. Defaults to the draft's, or Instagram"),
      format: CONTENT_FORMAT.optional().describe("For pasted text: post (default), carousel (one paragraph per slide) or video (a script)"),
    }),
    execute: async (input, { toolCallId, abortSignal }) => {
      const what = input.draft ? "the draft" : input.text ? "your post" : input.jobId && isMediaSetId(input.jobId) ? "the slides" : "the video";
      const node = canvasNode(writer, { action: "critique", title: `Review ${what}`, call: toolCallId });
      node.start(what === "the video" ? "Getting the video" : "Running the checks");

      return runOnNode(node, async (): Promise<Review & { summary: string }> => {
        const repo = new ContentRepository();
        let review: Review;
        const piece = async (p: Piece, source: Review["source"]) => {
          const recent = (await optional("Reading recent posts", () => repo.recentWords(project.id, 30, ["post"]))) ?? [];
          node.step(p.images ? "Looking at it like a viewer" : "Reading it like a viewer", 0.4);
          return reviewSchema.parse({ ...(await reviewPiece(ask(abortSignal), { piece: p, project, recent })), source });
        };

        if (input.draft) {
          const saved = await optional("Loading a draft", () => repo.draft(project.id, input.draft!));
          if (!saved) throw new AppError("bad_request", "That draft wasn't found. Draft it again with draft_content, or paste the text.", { retryable: false });
          const pick = saved.angles[input.angle ?? saved.chosen] ?? saved.angles[saved.chosen];
          review = await piece({ draft: pick, brief: { ...saved.brief, platform: input.platform ?? saved.brief.platform } }, { kind: "draft", id: input.draft, name: `Draft: “${pick.angle}”` });
        } else if (input.text?.trim()) {
          review = await piece(fromText(input.text, input.platform ?? "instagram", input.format), { kind: "text", id: toolCallId, name: input.name ?? "Your post" });
        } else if (input.jobId && isMediaSetId(input.jobId)) {
          const set = await getMediaSet(input.jobId);
          if (!set) throw new AppError("bad_request", "That carousel wasn't found. Make it again with make_media.", { retryable: false });
          review = await piece(fromSet(set, input.platform ?? "instagram"), { kind: "set", id: set.id, name: set.kind === "image" ? `Image: “${set.title}”` : `Carousel: “${set.title}”` });
        } else {
          const v = await videoFrom(input, node, abortSignal);
          if (!v) throw new AppError("bad_request", NOTHING, { retryable: false });
          review = await reviewVideo({ ...v, subject: input.subject, project, node, signal: abortSignal });
        }

        const weakest = review.rubric.reduce<(typeof review.rubric)[number] | undefined>((w, r) => (!w || r.score < w.score ? r : w), undefined);
        const failed = review.checks?.filter((c) => !c.ok).length ?? 0;
        node.done(`${Math.round(review.score)}/100${weakest ? ` · weakest: ${weakest.label}` : ""}${failed ? ` · ${failed} check${failed > 1 ? "s" : ""} failed` : ""}`, {
          review: { score: review.score, rubric: review.rubric.slice(0, 4).map(({ label, score }) => ({ label, score })) },
        });
        return { ...review, summary: `${Math.round(review.score)}/100. ${review.summary}` };
      });
    },
  });
