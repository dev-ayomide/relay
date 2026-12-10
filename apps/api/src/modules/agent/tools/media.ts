import { tool } from "ai";
import { z } from "zod";
import { canvasNode, runOnNode } from "../canvas";
import type { Draft } from "@relay/shared/schemas";
import type { MakeMediaOutput } from "@relay/shared/ui";
import { makeMediaSet } from "@/carousel/make-carousel";
import { AssetService } from "@/modules/assets/service";
import { ContentRepository } from "@/modules/content/repository";
import { draftContent, writeBrief } from "@/modules/content/service";
import { ask } from "./content";
import type { ToolContext } from "./context";
import { AppError } from "@/http/errors";
import { optional } from "@/utils/attempt";
import { makeStory, storySeconds } from "@/video/make-story";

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
      "Pass `asset` (an id from find_assets) to use a real picture instead of an AI one (carousel or image). Returns a jobId for publish and review.",
    inputSchema: z.object({
      format: z.enum(["video", "carousel", "image"]).optional().describe("Defaults to the draft's format (a text post becomes an image)"),
      draft: z.string().max(120).optional().describe("The id draft_content returned"),
      angle: z.number().int().min(0).max(2).optional().describe("Which of the draft's angles, counting from 0. Defaults to the one it picked"),
      idea: z.string().max(500).optional().describe("The hook or idea, when there's no draft"),
      seconds: z.number().int().min(8).max(25).default(14).describe("Video only"),
      asset: z.string().max(60).optional().describe("Carousel or image: an asset id from find_assets. A screenshot goes on the last slide; a photo behind the image or the cover"),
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

        const asset = input.asset ? await optional("Loading an asset", () => new AssetService().get(project.id, input.asset!)) : undefined;
        if (input.asset && !asset) throw new AppError("bad_request", "That picture wasn't found. Look again with find_assets.", { retryable: false });
        // The library's home-page screenshot from this week, if any; taking a new one also adds it to the library.
        const site =
          format === "carousel" && asset?.kind !== "screenshot"
            ? await optional("Site screenshot", async () => {
                const shots = await new AssetService().siteShots(project, { signal: abortSignal });
                return (shots.find((a) => a.page && new URL(a.page).pathname === "/") ?? shots[0])?.url;
              }, abortSignal)
            : undefined;
        const set = await makeMediaSet({
          kind: format,
          texts: format === "image" ? [pick.hook] : pick.parts.map((p) => p.text),
          title: pick.angle,
          caption: captionFrom(pick),
          photo: pick.idea,
          asset,
          siteShot: site,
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
