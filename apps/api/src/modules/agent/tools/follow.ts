import { tool } from "ai";
import { z } from "zod";
import { AppError } from "@/http/errors";
import { formatAt } from "@/utils/time";
import { FOLLOW_UP_MAX_DAYS, MAX_FOLLOW_UPS, wakeService } from "@/modules/wake/service";
import { canvasNode, runOnNode } from "../canvas";
import type { ToolContext } from "./context";

const clip = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** What the canvas card lists: everything watched, TikTok handles with @. */
const shown = (ws: { kind: string; value: string }[]) => ws.slice(0, 4).map((w) => (w.kind === "account" ? `@${w.value}` : `“${w.value}”`));

/** The agent acting on its own later: a proposal for the inbox, a reminder to itself, an account or topic to watch. */

export const suggest = (ctx: ToolContext) =>
  tool({
    description:
      "Put one clear proposal in the user's inbox for later, with the reason: it arrives as a new chat from you, where you prepare it. " +
      "For something worth doing that isn't what the user asked for right now (a follow-up post while one is hot, a reply worth sending, a date coming up). " +
      "Not for what the user asked in this chat: do that now. At most three suggestions reach the user a day, so suggest only what clearly matters.",
    inputSchema: z.object({
      title: z.string().min(3).max(80).describe("What you propose, in a few words: 'A follow-up to the to-do list post'."),
      why: z.string().min(3).max(300).describe("Why it matters now, with the fact behind it."),
      when: z.enum(["today", "this_week", "whenever"]).optional().describe("How soon it matters. Default this_week."),
    }),
    execute: async ({ title, why, when }, { toolCallId }) => {
      const node = canvasNode(ctx.writer, { action: "later", title: "Suggest", call: toolCallId });
      node.start("Putting it in the inbox");
      return runOnNode(node, async () => {
        const r = await wakeService.suggestFromAgent(ctx.project.id, { title, why, when: when ?? "this_week" });
        const summary = r.status === "queued" ? "In the inbox: I'm preparing it now" : r.status === "waiting" ? "Saved: it waits for tomorrow's suggestions" : "Not sent";
        node.done(summary, { memories: [clip(title)] });
        return { summary, status: r.status, ...(r.status !== "queued" && r.reason ? { note: r.reason } : {}) };
      });
    },
  });

export const followUp = (ctx: ToolContext) =>
  tool({
    description:
      "Set a reminder to come back to something yourself ('check how this post did on Thursday', 'look at the launch numbers next week'). " +
      "When it's due you come back in this chat, while the user is away, and tell them what you found. Also lists or cancels the ones waiting. " +
      `At most ${MAX_FOLLOW_UPS} wait at once, up to ${FOLLOW_UP_MAX_DAYS} days ahead.`,
    inputSchema: z.object({
      action: z.enum(["set", "list", "cancel"]).optional().describe("Default set."),
      note: z.string().min(3).max(200).optional().describe("For set: what to check and why, as you'd say it to the user ('Check how your Tuesday carousel did'). It's shown to them."),
      at: z.string().datetime({ offset: true }).optional().describe("For set: ISO 8601 with the user's UTC offset, e.g. 2026-12-17T09:00:00+01:00, at least 10 minutes ahead."),
      id: z.string().max(20).optional().describe("For cancel: the follow-up's id, from list."),
    }),
    execute: async ({ action = "set", note, at, id }, { toolCallId }) => {
      const node = canvasNode(ctx.writer, { action: "later", title: action === "set" ? "Follow up" : action === "cancel" ? "Cancel a follow-up" : "Follow-ups", call: toolCallId });
      node.start(action === "set" ? "Setting a reminder" : "Looking at reminders");
      return runOnNode(node, async () => {
        const pid = ctx.project.id;
        let summary: string;
        let set: { id: string; at: string } | undefined;
        if (action === "set") {
          if (!note || !at) throw new AppError("bad_request", "To set a follow-up, give what to check (note) and when (at).");
          set = await wakeService.setFollowUp(pid, { note, at: new Date(at), threadId: ctx.threadId, timezone: ctx.timezone });
          summary = `I'll follow up ${formatAt(new Date(set.at), ctx.timezone)}`;
        } else if (action === "cancel") {
          if (!id) throw new AppError("bad_request", "Give the id of the follow-up to cancel.");
          summary = (await wakeService.cancelFollowUp(pid, id)) ? "Cancelled" : "No waiting follow-up has that id";
        } else summary = "";
        const pending = (await wakeService.followUps(pid)).map((f) => ({ ...f, when: formatAt(new Date(f.at), ctx.timezone) }));
        if (action === "list") summary = pending.length ? `${pending.length} waiting` : "None waiting";
        node.done(summary, { memories: pending.slice(0, 4).map((f) => clip(`${f.when} · ${f.note}`)) });
        return { summary, ...(set ? { id: set.id, at: set.at } : {}), pending };
      });
    },
  });

export const watchTool = (ctx: ToolContext) =>
  tool({
    description:
      "Start or stop watching a TikTok account (a competitor, a creator in the niche) or a topic. Watched accounts and topics are checked once a day; " +
      "when one has a post far above its usual, you start a chat to tell the user. Also lists what's watched. " +
      "Only TikTok can be watched for now. At most 5 at once.",
    inputSchema: z.object({
      action: z.enum(["start", "stop", "list"]),
      kind: z.enum(["account", "topic"]).optional().describe("account: a TikTok handle or profile link. topic: a few words or a hashtag."),
      value: z.string().min(2).max(100).optional(),
    }),
    execute: async ({ action, kind, value }, { toolCallId }) => {
      const node = canvasNode(ctx.writer, { action: "later", title: action === "start" ? "Watch" : action === "stop" ? "Stop watching" : "Watching", call: toolCallId });
      node.start(value ? (action === "stop" ? `Stopping ${value}` : `Watching ${value}`) : "Looking at what's watched");
      return runOnNode(node, async () => {
        const pid = ctx.project.id;
        if (action === "list") {
          const watching = await wakeService.watching(pid);
          const summary = watching.length ? `Watching ${watching.length}` : "Nothing watched yet";
          node.done(summary, { memories: shown(watching) });
          return { summary, watching };
        }
        if (!kind || !value) throw new AppError("bad_request", "Say what to watch: kind (account or topic) and value.");
        const label = (v: string) => (kind === "account" ? `@${v}` : `“${v}”`);
        if (action === "stop") {
          const r = await wakeService.stopWatch(pid, { kind, value });
          const summary = r.stopped ? `Stopped watching ${label(r.value)}` : `${label(r.value)} wasn't being watched`;
          node.done(summary, { memories: shown(r.watching) });
          return { summary, watching: r.watching };
        }
        const r = await wakeService.startWatch(pid, { kind, value });
        const summary = r.added ? `Watching ${label(r.value)}, checked daily` : "full" in r ? "Already watching 5" : `Already watching ${label(r.value)}`;
        node.done(summary, { memories: shown(r.watching) });
        return { summary, watching: r.watching, ...("full" in r ? { note: "At most 5 at once: stop one to watch another." } : {}) };
      });
    },
  });
