import { generateText, Output, tool } from "ai";
import { z } from "zod";
import { canvasNode, runOnNode } from "../canvas";
import { CALL, modelFor } from "@/ai/models";
import { AppError } from "@/http/errors";
import { DAYS, PLATFORM, planItemSchema, type PlanItem } from "@relay/shared/schemas";
import { applyEdit, findPost, type CalendarEdit, type PostMatch } from "@relay/shared/calendar";
import type { ToolContext } from "./context";
import { brandBrief } from "../instructions";

/* ------------------------------------------------------------------ */
/* plan_calendar                                                       */
/* ------------------------------------------------------------------ */

const planDraft = z.object({
  rationale: z.string().max(600).describe("One or two sentences on why this mix and timing"),
  items: z.array(planItemSchema.pick({ day: true, time: true, platform: true, format: true, title: true }).extend({ caption: z.string().max(2200).describe("The caption as it will be posted on this platform: hook first, then the point, a few hashtags at the end") })).min(4).max(12),
});

const fields = planItemSchema.pick({ day: true, time: true, platform: true, format: true, title: true, caption: true });

const short = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function planCalendar({ writer, project }: ToolContext) {
  return tool({
    description:
      "The content calendar. action 'week' drafts a new week (days, times, platforms, formats, working titles, captions) and replaces the calendar: only when the user wants a new plan. " +
      "'add', 'change' and 'remove' edit one post and leave the rest alone: name the post by `target` (its day; the platform whenever the user names one, so the wrong post is never moved; title words if that day has several), and give the new values in `post`. " +
      "For 'week', pass what you know works (from research earlier in the chat) as `notes`.",
    inputSchema: z.object({
      action: z.enum(["week", "add", "change", "remove"]),
      target: z.object({ day: z.enum(DAYS), platform: PLATFORM.optional(), title: z.string().max(160).optional() }).optional().describe("change/remove: which post"),
      post: fields.partial().optional().describe("add: the new post (day, time, platform, format, title, caption). change: only the fields that change, e.g. a new caption"),
      posts: z.number().int().min(4).max(12).optional().describe("week: how many posts. Defaults to the posts-per-week goal (or 7)"),
      platforms: z.array(PLATFORM).min(1).max(3).optional().describe("week: defaults to the linked accounts, or all three"),
      notes: z.string().max(800).optional().describe("week: patterns, hooks or goals to build the week around"),
    }),
    execute: async (input, { toolCallId, abortSignal }) => {
      if (input.action !== "week") return edit({ ...input, action: input.action }, toolCallId);
      const posts = input.posts ?? Math.max(4, Math.min(12, project.goals?.perWeek ?? 7));
      const node = canvasNode(writer, { action: "plan", title: "Plan next week", call: toolCallId });
      const targets = input.platforms?.length ? input.platforms : project.connected.length ? project.connected : PLATFORM.options;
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
            "times when this audience is online (24h, e.g. 8:30, 18:00); leave at least one rest day; titles are specific hooks, not topics; formats are 'Reel 0:20', 'Carousel' or 'Image'; " +
            "each caption fits its platform (Instagram: up to 2,200 characters, no more than 5 hashtags; TikTok: short, hook first; Facebook: plain sentences, no hashtag lists) and claims only what the brief says.",
          prompt: input.notes ? `Build the week around: ${input.notes}` : "Use the brand's content pillars. Lead with the strongest hook early in the week.",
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

  /** One post added, changed or removed, against the calendar the user last saw. No model call. */
  function edit(input: { action: "add" | "change" | "remove"; target?: PostMatch; post?: Partial<z.infer<typeof fields>> }, toolCallId: string) {
    const calendar: PlanItem[] = (project.calendar ?? []).map((p, i) => ({ ...p, id: `cal-${i}`, status: "draft" as const }));
    const verb = { add: "Add", change: "Change", remove: "Remove" }[input.action];
    const node = canvasNode(writer, { action: "plan", title: `${verb} a post`, call: toolCallId });
    node.start("Updating the calendar");
    return runOnNode(node, async () => {
      let e: CalendarEdit;
      if (input.action === "add") {
        const parsed = fields.safeParse({ format: "Reel 0:20", time: "9:00", platform: project.connected[0] ?? "instagram", ...input.post });
        if (!parsed.success) throw new AppError("bad_request", "A new post needs at least a day and a title.", { retryable: false });
        e = { op: "add", post: { ...parsed.data, id: `${toolCallId}-0` } };
      } else {
        if (!input.target) throw new AppError("bad_request", "Say which post: its day, and its platform or title if that day has more than one.", { retryable: false });
        const found = findPost(calendar, input.target);
        if (found === "none") throw new AppError("bad_request", `There's no post on ${input.target.day}${input.target.platform ? ` for ${input.target.platform}` : ""}.`, { retryable: false });
        if (found === "many") throw new AppError("bad_request", `${input.target.day} has more than one post: name its platform or title.`, { retryable: false });
        if (input.action === "change" && !Object.keys(input.post ?? {}).length) throw new AppError("bad_request", "Say what to change.", { retryable: false });
        const p = calendar[found];
        // Match on the found post exactly, so applying it elsewhere finds the same one.
        const match = { day: p.day, platform: p.platform, title: p.title };
        e = input.action === "remove" ? { op: "remove", match } : { op: "update", match, set: input.post ?? {} };
      }
      const items = applyEdit(calendar, e);
      const name = e.op === "add" ? e.post.title : e.match.title;
      const summary = e.op === "add" ? `Added “${name}” on ${e.post.day}.` : e.op === "remove" ? `Removed “${name}”.` : `Changed “${name}”: ${Object.entries(e.set).map(([k, v]) => (k === "caption" ? "new caption" : `${k} → ${v}`)).join(", ")}.`;
      node.done(short(summary, 60), { plan: items.map(({ day, platform }) => ({ day, platform })) });
      return { summary, items, edit: e };
    });
  }
}
