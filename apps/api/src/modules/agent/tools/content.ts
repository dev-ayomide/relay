import { generateText, Output, tool } from "ai";
import { z } from "zod";
import { CONTENT_FORMAT, PLATFORM, type Brief } from "@relay/shared/schemas";
import { CALL, modelFor } from "@/ai/models";
import { AppError } from "@/http/errors";
import { optional } from "@/utils/attempt";
import { ContentRepository } from "@/modules/content/repository";
import { draftContent as draft, writeBrief as brief, type Ask } from "@/modules/content/service";
import { canvasNode, runOnNode } from "../canvas";
import type { ToolContext } from "./context";

export const ask =
  (abortSignal?: AbortSignal): Ask =>
  async ({ schema, system, prompt, reader, images }) => {
    const input = images?.length
      ? { messages: [{ role: "user" as const, content: [...images.map((url) => ({ type: "file" as const, mediaType: "image/jpeg", data: new URL(url) })), { type: "text" as const, text: prompt }] }] }
      : { prompt };
    const { output } = await generateText({ ...CALL, model: modelFor(reader ? "orchestrate" : "subtask"), abortSignal, output: Output.object({ schema }), system, ...input });
    return output as z.infer<typeof schema>;
  };

const short = (s: string, n = 48) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const SIGNAL = { watch: "hold attention", like: "earn a save", send: "get sent on" } as const;

const briefInput = {
  topic: z.string().min(1).max(400).describe("What the post is about"),
  platform: PLATFORM.optional().describe("Defaults to the first linked account"),
  format: CONTENT_FORMAT.optional().describe("video, carousel or post. Leave out to let the brief choose"),
  notes: z.string().max(2000).optional().describe("What you know that should shape it: research findings with numbers and dates, the user's ask, past results"),
};

export const writeBrief = ({ writer, project }: ToolContext) =>
  tool({
    description:
      "Write the brief for one post before drafting: who it's for, the one promise, the proof, the format and the number it should move. " +
      "Pass research findings and anything the user said as `notes`. Returns a brief id for draft_content.",
    inputSchema: z.object(briefInput),
    execute: async (input, { toolCallId, abortSignal }) => {
      const node = canvasNode(writer, { action: "brief", title: `Brief: ${short(input.topic)}`, call: toolCallId });
      node.start("Choosing the audience, promise and proof");
      return runOnNode(node, async () => {
        const b = await brief(ask(abortSignal), project, input);
        node.done(`${b.format} for ${b.platform} · ${SIGNAL[b.signal]}`, { hooks: [b.promise, `Moves: ${b.metric}`] });
        return { summary: `Brief: ${b.promise}`, id: `brief:${toolCallId}`, brief: b };
      });
    },
  });

export const draftContent = ({ writer, project }: ToolContext) =>
  tool({
    description:
      "Draft a post from a brief: three clearly different angles, checked in code (length, safe zones, brand rules, repeats, unsupported claims, voiceover on the first frame), " +
      "read by a critic, fixed at most twice, and the best one chosen with the reason. Pass `brief` from write_brief; without one, give a topic and a brief is written first.",
    inputSchema: z.object({ brief: z.string().max(120).optional().describe("The id write_brief returned"), ...briefInput, topic: briefInput.topic.optional() }),
    execute: async (input, { toolCallId, abortSignal }) => {
      const node = canvasNode(writer, { action: "captions", title: `Draft ${input.topic ? `“${short(input.topic, 40)}”` : "from the brief"}`, call: toolCallId });
      node.start(input.brief ? "Reading the brief" : "Writing a brief first");
      return runOnNode(node, async () => {
        const repo = new ContentRepository();
        const a = ask(abortSignal);
        let b: Brief | undefined = input.brief ? await optional("Loading a brief", () => repo.brief(project.id, input.brief!)) : undefined;
        if (!b) {
          if (!input.topic) throw new AppError("bad_request", "That brief wasn't found. Write a new one with write_brief, or give a topic.", { retryable: false });
          b = await brief(a, project, { topic: input.topic, platform: input.platform, format: input.format, notes: input.notes });
        }
        const recent = (await optional("Reading recent posts", () => repo.recentWords(project.id))) ?? [];
        const r = await draft(a, { brief: b, project, recent, onStep: (line) => node.step(line) });
        const best = r.angles[r.chosen];
        const passed = best.checks.every((c) => c.ok);
        node.done(`Picked “${best.angle}”${passed ? " · all checks pass" : " · needs a look"}${r.rounds ? ` · ${r.rounds} fix round${r.rounds > 1 ? "s" : ""}` : ""}`, {
          hooks: [best.hook, ...r.angles.filter((_, i) => i !== r.chosen).map((d) => d.hook)],
        });
        return {
          summary: `Three angles; picked “${best.angle}”: ${r.why}`,
          id: `draft:${toolCallId}`,
          ...(input.brief ? { briefId: input.brief } : {}),
          ...r,
        };
      });
    },
  });
