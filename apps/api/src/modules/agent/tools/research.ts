import { generateText, Output, tool } from "ai";
import { z } from "zod";
import { brandFromSite } from "@/modules/site/service";
import { canvasNode, runOnNode } from "../canvas";
import { CALL, modelFor } from "@/ai/models";
import { nichePatternSchema, type NichePost } from "@relay/shared/schemas";
import type { ToolContext } from "./context";
import { topTikToks, type TikTokPost } from "@/integrations/research/tiktok";
import { lastScrape, saveScrape } from "@/integrations/research/cache";
import { logger } from "@/config/logger";
import { AppError, errorDetails } from "@/http/errors";

/* ------------------------------------------------------------------ */
/* read_site                                                           */
/* ------------------------------------------------------------------ */

export const readSite = ({ writer }: ToolContext) =>
  tool({
    description:
      "Read a product website and build its brand profile (audience, tone, content pillars, niche hashtags). " +
      "Use when the project has no profile yet, or the user asks you to (re)read their site.",
    inputSchema: z.object({ url: z.string().describe("The site to read, e.g. tempo.so") }),
    execute: async ({ url }, { toolCallId, abortSignal }) => {
      const node = canvasNode(writer, { action: "read", title: "Read the site", call: toolCallId });
      node.start(`Reading ${url}`);
      return runOnNode(node, async () => {
        const { profile, url: read } = await brandFromSite(url, abortSignal);
        node.done(`${profile.audience.slice(0, 2).join(" · ")} · #${profile.hashtags[0]}`);
        return { summary: `Read ${read}. ${profile.summary}`, profile };
      });
    },
  });

/* ------------------------------------------------------------------ */
/* scout_niche                                                         */
/* ------------------------------------------------------------------ */

const PALETTE: [string, string][] = [
  ["#FFD6A5", "#FF8FA3"],
  ["#C3B8FF", "#7C6CF2"],
  ["#B8F2E6", "#5ED0B5"],
  ["#FFE29A", "#FFB547"],
  ["#E3E3FF", "#9AA8FF"],
  ["#FFC2D1", "#F25CA2"],
];
const HEIGHTS = [300, 230, 270, 210, 290, 240, 260, 220];

const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const engagement = (p: TikTokPost) => (p.views ? ((p.likes + p.comments + p.shares + p.saves) / p.views) * 100 : 0);
/** Views relative to audience size, so a small account's breakout beats a big account's average post. */
const outlier = (p: TikTokPost) => p.views / Math.sqrt((p.followers ?? 0) + 5_000);

const annotation = z.object({
  summary: z.string().max(800).describe("2 sentences: what's working in this niche right now, with one number"),
  patterns: z.array(nichePatternSchema).min(2).max(5),
  posts: z
    .array(
      z.object({
        id: z.string(),
        hook: z.string().max(200).describe("The post's hook as a viewer would read it in the first second, at most 12 words"),
        why: z.array(z.string().max(60)).min(1).max(3).describe("1-3 tags for why it works, 1-3 words each, e.g. 'Confession hook'"),
      }),
    )
    .describe("One entry per post in TOP, same ids"),
});

export const scoutNiche = ({ writer, project }: ToolContext) =>
  tool({
    description:
      "Research what's working in the product's niche right now: pulls top recent TikToks for niche hashtags, ranks them by views " +
      "relative to follower count, and groups their hooks into patterns. Shows a board of real posts to the user.",
    inputSchema: z.object({
      hashtags: z.array(z.string()).max(3).optional().describe("Niche hashtags without '#'. Defaults to the brand profile's hashtags."),
    }),
    execute: async ({ hashtags }, { toolCallId, abortSignal }) => {
      const tags = (hashtags?.length ? hashtags : project.profile?.hashtags ?? []).slice(0, 3);
      const node = canvasNode(writer, { action: "scout", title: "Scan the niche", call: toolCallId });
      node.start(tags.length ? `Searching #${tags.join(" #")}` : "Finding niche hashtags");

      return runOnNode(node, async () => {
        if (!tags.length) throw new AppError("bad_request", "No hashtags to search. Read the site first or give me some.");
        // Live scrape; if the scraper fails, fall back to the last good one for these hashtags (and say so).
        let cachedAt: string | undefined;
        let all: TikTokPost[];
        try {
          all = await topTikToks(tags, { perTag: 12, signal: abortSignal });
          await saveScrape(tags, all);
        } catch (e) {
          if (abortSignal?.aborted) throw e;
          const snap = await lastScrape(tags);
          if (!snap) throw e;
          logger.warn("Live research failed; using the cached scrape", { error: errorDetails(e) });
          cachedAt = snap.at;
          node.step(`Live search failed; using research from ${ago(snap.at)}`, 0.4);
          all = snap.posts;
        }
        const creators = new Set(all.map((p) => p.author)).size;
        node.step(`Read ${all.length} posts from ${creators} creators`, 0.6);

        const ranked = [...all].sort((a, b) => outlier(b) - outlier(a));
        const top = ranked.slice(0, 8);
        node.step("Grouping hook patterns", 0.8);

        const { output } = await generateText({
          ...CALL,
          model: modelFor("subtask"),
          abortSignal,
          output: Output.object({ schema: annotation }),
          system: `You analyse short-form video for ${project.name} (${project.tagline}). Be concrete and brief.`,
          prompt:
            `TOP (annotate each):\n${top.map(line).join("\n")}\n\n` +
            `OTHERS (for patterns only):\n${ranked.slice(8, 24).map(line).join("\n")}`,
        });

        const notes = new Map(output.posts.map((p) => [p.id, p]));
        const posts: NichePost[] = top.map((p, i) => ({
          id: p.id,
          creator: `@${p.author}`,
          platform: "tiktok",
          views: compact(p.views),
          viewsN: p.views / 1e6,
          er: `${engagement(p).toFixed(1)}%`,
          hook: notes.get(p.id)?.hook ?? (p.caption.split(/[.!?\n]/)[0] || "Untitled").slice(0, 90),
          why: notes.get(p.id)?.why ?? [],
          length: clock(p.seconds),
          bg: PALETTE[i % PALETTE.length],
          h: HEIGHTS[i % HEIGHTS.length],
          cover: p.cover,
          url: p.url,
          videoId: p.id,
        }));

        const lead = output.patterns[0];
        node.done(`${output.patterns.length} patterns · ${lead ? `${lead.name} leads` : `${posts.length} posts`}`, {
          posts,
        });
        return {
          summary: output.summary,
          hashtags: tags,
          patterns: output.patterns,
          posts,
          ...(cachedAt ? { note: `Live TikTok search failed, so this uses the last research for these hashtags, from ${ago(cachedAt)}. Tell the user.` } : {}),
        };
      });
    },
  });

function ago(iso: string) {
  const h = Math.round((Date.now() - Date.parse(iso)) / 3_600_000);
  return h < 1 ? "the last hour" : h < 48 ? `${h} hour${h === 1 ? "" : "s"} ago` : `${Math.round(h / 24)} days ago`;
}

function line(p: TikTokPost) {
  return `- id=${p.id} @${p.author} (${compact(p.followers ?? 0)} followers) ${compact(p.views)} views, ${engagement(p).toFixed(1)}% eng, ${Math.round(p.seconds)}s: "${p.caption.replace(/\s+/g, " ").slice(0, 220)}"`;
}
