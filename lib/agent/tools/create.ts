import "server-only";
import { generateText, Output, tool } from "ai";
import { z } from "zod";
import { canvasNode, runOnNode } from "../canvas";
import { CALL, modelFor } from "../models";
import { DAYS, PLATFORM, planItemSchema } from "../schemas";
import type { ToolContext } from "./context";
import { brandBrief } from "../instructions";

/* ------------------------------------------------------------------ */
/* plan_week                                                           */
/* ------------------------------------------------------------------ */

const planDraft = z.object({
  rationale: z.string().max(600).describe("One or two sentences on why this mix and timing"),
  items: z.array(planItemSchema.omit({ id: true, status: true })).min(4).max(12),
});

export const planWeek = ({ writer, project }: ToolContext) =>
  tool({
    description:
      "Draft next week's content calendar (days, times, platforms, formats, working titles). Shows an editable board to the user. " +
      "Pass what you know works (from research earlier in the chat) as `notes`.",
    inputSchema: z.object({
      posts: z.number().int().min(4).max(12).optional().describe("How many posts in the week. Defaults to the posts-per-week goal (or 7)."),
      platforms: z.array(PLATFORM).min(1).max(3).optional().describe("Defaults to the linked accounts, or all three"),
      notes: z.string().max(800).optional().describe("Patterns, hooks or goals to build the week around"),
    }),
    execute: async ({ posts: asked, platforms, notes }, { toolCallId, abortSignal }) => {
      const posts = asked ?? Math.max(4, Math.min(12, project.goals?.perWeek ?? 7));
      const node = canvasNode(writer, { action: "plan", title: "Plan next week", call: toolCallId });
      const targets = platforms?.length ? platforms : project.connected.length ? project.connected : PLATFORM.options;
      node.start(`Drafting ${posts} posts for ${targets.length} platform${targets.length > 1 ? "s" : ""}`);

      return runOnNode(node, async () => {
        const { output } = await generateText({
          ...CALL,
          model: modelFor("subtask"),
          abortSignal,
          output: Output.object({ schema: planDraft }),
          system:
            `You plan a week of short-form social posts for this brand.\n${brandBrief(project)}\n` +
            `Rules: exactly ${posts} posts; only these platforms: ${targets.join(", ")}; days from ${DAYS.join(", ")}; ` +
            "times when this audience is online (24h, e.g. 8:30, 18:00); leave at least one rest day; titles are specific hooks, not topics.",
          prompt: notes ? `Build the week around: ${notes}` : "Use the brand's content pillars. Lead with the strongest hook early in the week.",
        });

        const items = output.items
          .filter((x) => targets.includes(x.platform))
          .map((x, i) => ({ ...x, id: `${toolCallId}-${i}`, status: i === 0 ? ("ready" as const) : ("draft" as const) }));
        const days = new Set(items.map((x) => x.day)).size;
        node.done(`${items.length} posts · ${targets.length} platform${targets.length > 1 ? "s" : ""} · ${days} days`, {
          plan: items.map(({ day, platform }) => ({ day, platform })),
        });
        return { summary: output.rationale, items };
      });
    },
  });

/* ------------------------------------------------------------------ */
/* write_copy                                                          */
/* ------------------------------------------------------------------ */

const KIND_LABEL = { hooks: "Hooks", captions: "Captions", hashtags: "Hashtag sets", scripts: "Script beats" } as const;

export const writeCopy = ({ writer, project }: ToolContext) =>
  tool({
    description: "Write short-form copy in the brand's voice: hooks, captions, hashtag sets or script beats. Shows a copyable list.",
    inputSchema: z.object({
      kind: z.enum(["hooks", "captions", "hashtags", "scripts"]),
      count: z.number().int().min(1).max(10).default(5),
      platform: PLATFORM.optional(),
      topic: z.string().max(400).optional().describe("What the copy is about, or the post it's for"),
    }),
    execute: async ({ kind, count, platform, topic }, { toolCallId, abortSignal }) => {
      const label = KIND_LABEL[kind];
      const node = canvasNode(writer, { action: "captions", title: `Write ${label.toLowerCase()}`, call: toolCallId });
      node.start("Drafting in your voice");

      return runOnNode(node, async () => {
        const { output } = await generateText({
          ...CALL,
          model: modelFor("subtask"),
          abortSignal,
          output: Output.object({ schema: z.object({ items: z.array(z.string().max(600)).min(1).max(10) }) }),
          system:
            `You write ${kind} for short-form social video.\n${brandBrief(project)}\n` +
            "Specific beats generic: real numbers, concrete moments, no hype words, no emoji unless the tone calls for it. " +
            (kind === "hooks" ? "Each hook at most 10 words, readable in one second on screen." : "") +
            (kind === "hashtags" ? "Each item is one set of 4-6 hashtags mixing broad and niche, space separated, with '#'." : ""),
          prompt: `Write ${count} ${kind}${platform ? ` for ${platform}` : ""}.${topic ? ` About: ${topic}` : ""}`,
        });
        const items = output.items.slice(0, count);
        node.done(`${items.length} ${label.toLowerCase()} ready`, { hooks: items.slice(0, 5) });
        return { summary: `Wrote ${items.length} ${kind}.`, title: label, items };
      });
    },
  });
