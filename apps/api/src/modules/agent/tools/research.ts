import { generateText, Output, tool } from "ai";
import { z } from "zod";
import { brandFromSite } from "@/modules/site/service";
import { canvasNode, runOnNode } from "../canvas";
import { CALL, modelFor } from "@/ai/models";
import { nichePatternSchema, SOURCE, type NichePost, type Source } from "@relay/shared/schemas";
import type { ReadSourceOutput, ResearchInput, ResearchOutput, SourceStatus } from "@relay/shared/ui";
import type { ToolContext } from "./context";
import { sources } from "@/integrations/sources";
import { AppError } from "@/http/errors";
import { beats, compact, rank, type Ranked } from "@/modules/research/rank";
import { label, ResearchService, tagsOf } from "@/modules/research/service";
import { SourceService } from "@/modules/sources/service";
import { ask } from "./content";

/* ------------------------------------------------------------------ */
/* read_source                                                         */
/* ------------------------------------------------------------------ */

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const sameSite = (a: string, b: string) => {
  const host = (u: string) => URL.parse(/^https?:\/\//.test(u) ? u : `https://${u}`);
  const x = host(a);
  const y = host(b);
  return !!x && !!y && x.hostname.replace(/^www\./, "") === y.hostname.replace(/^www\./, "") && x.pathname.replace(/\/$/, "") === y.pathname.replace(/\/$/, "");
};

export const readSource = ({ writer, project }: ToolContext) =>
  tool({
    description:
      "Read something about the product and keep what's worth posting about. The product's home page with site=true (or when there's no brand profile yet) builds the brand profile: audience, tone, pillars, niche hashtags. " +
      "Any other link (an article, changelog, docs page, launch post or PDF), a file the user attached (its sourceUrl) or pasted text gives a summary, facts quoted word for word, dated updates and post ideas. " +
      "Pass its facts to write_brief as notes: they're proof a post can use.",
    inputSchema: z.object({
      url: z.string().max(500).optional().describe("A link, or an attached file's sourceUrl"),
      text: z.string().max(40_000).optional().describe("Text the user pasted, when there's no link"),
      name: z.string().max(120).optional().describe("The file's name, or what the pasted text is"),
      site: z.boolean().optional().describe("True to (re)build the brand profile from the product's site"),
    }),
    execute: async ({ url, text, name, site }, { toolCallId, abortSignal }): Promise<ReadSourceOutput> => {
      const profileRead = !text && (site || (!project.profile && !!url && sameSite(url, project.url)) || (!url && !project.profile));
      const target = url ?? (profileRead ? project.url : undefined);
      const node = canvasNode(writer, { action: "read", title: profileRead ? "Read the site" : `Read ${name ?? (url ? short(url.replace(/^https?:\/\/(www\.)?/, ""), 40) : "your text")}`, call: toolCallId });
      node.start(target ? `Reading ${name ?? target}` : "Reading your text");
      return runOnNode(node, async () => {
        if (profileRead) {
          const { profile, url: read } = await brandFromSite(target!, abortSignal);
          node.done(`${profile.audience.slice(0, 2).join(" · ")} · #${profile.hashtags[0]}`);
          return { kind: "site", summary: `Read ${read}. ${profile.summary}`, profile };
        }
        const doc = await new SourceService().read(ask(abortSignal), project, { url, text, name, signal: abortSignal, onStep: (line) => node.step(line) });
        node.done(`${doc.kind} · ${doc.facts.length} fact${doc.facts.length === 1 ? "" : "s"}${doc.updates.length ? ` · ${doc.updates.length} updates` : ""}`, { hooks: doc.ideas.slice(0, 2) });
        const facts = doc.facts.map((f) => `- ${f.text} ("${f.quote}")`).join("\n");
        return { kind: "source", summary: `${doc.title}: ${doc.summary}${facts ? `\nFacts:\n${facts}` : "\nNo facts quoted word for word."}`.slice(0, 2000), source: doc };
      });
    },
  });

/* ------------------------------------------------------------------ */
/* research                                                            */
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
const ORDER: Source[] = ["tiktok", "youtube", "bluesky", "instagram"];
const RECENT_DAYS = 90;

const service = new ResearchService();

const clock = (s?: number) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "");
const day = (iso: string) => (iso ? iso.slice(0, 10) : "date unknown");
const engagement = (p: Ranked) => {
  const { views, likes, comments, shares } = p.counts;
  return views ? `${((((likes ?? 0) + (comments ?? 0) + (shares ?? 0)) / views) * 100).toFixed(1)}%` : likes !== undefined ? `${compact(likes)} likes` : "";
};

const annotation = z.object({
  summary: z.string().max(800).describe("2 sentences: what's working right now, with one number and the platforms it holds on"),
  patterns: z.array(nichePatternSchema).min(1).max(5),
  posts: z
    .array(
      z.object({
        id: z.string(),
        hook: z.string().max(200).describe("The post's hook as a viewer meets it in the first second, at most 12 words"),
        why: z.array(z.string().max(60)).min(1).max(3).describe("1-3 tags for why it works, 1-3 words each, e.g. 'Confession hook'"),
      }),
    )
    .describe("One entry per post in TOP, same ids"),
});

/**
 * The best posts to show: each platform's top post first, so every platform that answered is seen,
 * then the rest by rank, at most two per account so one creator can't fill the board.
 */
export function pick(ranked: Ranked[], n: number) {
  const out: Ranked[] = [];
  const per = new Map<string, number>();
  const take = (p: Ranked) => {
    out.push(p);
    per.set(`${p.platform}:${p.author}`, (per.get(`${p.platform}:${p.author}`) ?? 0) + 1);
  };
  for (const platform of ORDER) {
    const best = ranked.find((p) => p.platform === platform);
    if (best && out.length < n) take(best);
  }
  for (const p of ranked) if (out.length < n && !out.includes(p) && (per.get(`${p.platform}:${p.author}`) ?? 0) < 2) take(p);
  return out.sort((a, b) => ranked.indexOf(a) - ranked.indexOf(b));
}

function line(p: Ranked, i: number) {
  const count = p.value === undefined ? "" : `${compact(p.value)} ${p.metric}`;
  const vs = beats(p) ?? (p.normal ? "about its usual" : "no baseline");
  return `- id=${i} ${label(p.platform)} ${p.format} by ${p.author}, ${day(p.postedAt)}: ${count} (${vs}). "${p.text.replace(/\s+/g, " ").slice(0, 220)}"`;
}

function titleFor({ about, query }: Pick<ResearchInput, "about" | "query">) {
  const q = query.length > 28 ? `${query.slice(0, 27)}…` : query;
  return about === "topic" ? `Research “${q}”` : about === "account" ? `Study ${q.startsWith("@") ? q : `@${q}`}` : "Study a post";
}

export const research = ({ writer, project, accounts }: ToolContext) =>
  tool({
    description:
      "Research what's working on social media right now. about='topic' searches a subject across TikTok, YouTube and Bluesky; " +
      "about='account' studies one account (a competitor, a creator); about='post' studies a single post from its link. " +
      "Posts are ranked by how far they beat their own account's usual numbers. Every post comes with its platform, date and link: " +
      "cite them, and say which platforms couldn't answer rather than guessing for them. Shows a board of real posts to the user.",
    inputSchema: z.object({
      about: z.enum(["topic", "account", "post"]),
      query: z.string().min(1).max(200).describe("Topic words ('focus apps'), a handle ('@flowtime'), or a post link"),
      platforms: z.array(SOURCE).min(1).max(4).optional().describe("Only these platforms. Default: every platform that can answer"),
      hashtags: z.array(z.string()).max(3).optional().describe("TikTok hashtags to search as well, without '#'. Pass the brand's niche hashtags when researching its own niche"),
      detail: z.enum(["short", "full"]).optional().describe("short (default): hooks, numbers and links; full: also each post's text"),
    }),
    execute: async (input, { toolCallId, abortSignal }): Promise<ResearchOutput> => {
      const all = sources({ instagram: accounts.instagram });
      const asked = (input.platforms?.length ? input.platforms : ORDER).filter((p) => all[p].supports.includes(input.about) || input.platforms?.includes(p));
      const node = canvasNode(writer, { action: "scout", title: titleFor(input), call: toolCallId });
      node.start(`Searching ${asked.map(label).join(", ")}`);

      return runOnNode(node, async () => {
        const hashtags = tagsOf(input.hashtags);
        const { posts: found, statuses } = await service.gather(
          asked.map((p) => all[p]),
          { about: input.about, query: input.query, hashtags, signal: abortSignal },
        );
        const answered = statuses.filter((s) => s.found > 0);
        if (!answered.length) throw new AppError("upstream", `No posts found. ${statuses.map((s) => `${label(s.platform)}: ${s.error ?? "nothing matched"}`).join(" ")}`, { retryable: false });
        node.step(`Read ${found.length} posts from ${answered.map((s) => label(s.platform)).join(", ")}`, 0.55);

        // TikTok's search isn't limited by date the way the others are: keep topic research recent.
        const since = Date.now() - RECENT_DAYS * 86_400_000;
        const ranked = rank(input.about === "topic" ? found.filter((p) => !p.postedAt || Date.parse(p.postedAt) >= since) : found);
        if (!ranked.length) throw new AppError("upstream", `Nothing from the last ${RECENT_DAYS} days matched.`, { retryable: false });
        const top = pick(ranked, input.detail === "full" ? 12 : 8);
        node.step("Finding the patterns", 0.8);
        const { output } = await generateText({
          ...CALL,
          model: modelFor("subtask"),
          abortSignal,
          output: Output.object({ schema: annotation }),
          system: `You analyse social media posts for ${project.name} (${project.tagline}). Be concrete and brief. Use only the posts given.`,
          prompt: `TOP (annotate each):\n${top.map(line).join("\n")}\n\nOTHERS (for patterns only):\n${ranked.filter((p) => !top.includes(p)).slice(0, 16).map((p, i) => line(p, i + 100)).join("\n")}`,
        });

        const notes = new Map(output.posts.map((p) => [p.id, p]));
        const posts: NichePost[] = top.map((p, i) => ({
          id: `${p.platform}:${p.id}`,
          creator: p.author.startsWith("@") || p.platform === "youtube" ? p.author : `@${p.author}`,
          platform: p.platform,
          views: p.value === undefined ? "–" : compact(p.value),
          viewsN: (p.value ?? 0) / 1e6,
          metric: p.metric,
          er: engagement(p),
          hook: notes.get(String(i))?.hook ?? (p.text.split(/[.!?\n]/)[0] || "Untitled").slice(0, 90),
          why: notes.get(String(i))?.why ?? [],
          length: clock(p.seconds),
          bg: PALETTE[i % PALETTE.length],
          h: HEIGHTS[i % HEIGHTS.length],
          ...(p.cover ? { cover: p.cover } : {}),
          url: p.url,
          ...(p.videoId ? { videoId: p.videoId } : {}),
          ...(p.postedAt ? { date: p.postedAt } : {}),
          ...(beats(p) ? { beats: beats(p) } : {}),
          ...(p.basis ? { basis: p.basis } : {}),
        }));

        const missing = statuses.filter((s) => s.error && !s.cached).map((s) => `${label(s.platform)} (${s.error})`);
        const stale = statuses.filter((s) => s.cached).map((s) => `${label(s.platform)} failed live, so its posts are from ${day(s.cached!)}`);
        const note = [missing.length ? `Couldn't use: ${missing.join("; ")}.` : "", stale.length ? `${stale.join("; ")}. Tell the user.` : ""].filter(Boolean).join(" ");
        const lead = output.patterns[0];
        node.done(`${posts.length} posts · ${answered.map((s) => label(s.platform)).join(", ")}${lead ? ` · ${lead.name} leads` : ""}`, { posts: posts.slice(0, 8) });
        return {
          summary: output.summary,
          about: input.about,
          query: input.query,
          sources: statuses,
          patterns: output.patterns,
          posts,
          hashtags,
          ...(note ? { note } : {}),
        };
      });
    },
    toModelOutput: ({ input, output }) => ({ type: "text" as const, value: forModel(output, input.detail === "full") }),
  });

/** What the model reads: the findings with links and dates, not the board's colours and sizes. */
export function forModel(o: ResearchOutput, full: boolean) {
  const status = (s: SourceStatus) => `${label(s.platform)}: ${s.found ? `${s.found} posts${s.cached ? ` (saved ${day(s.cached)})` : ""}` : `none (${s.error ?? "nothing matched"})`}`;
  return [
    o.summary,
    `Sources: ${o.sources.map(status).join("; ")}`,
    `Patterns: ${o.patterns.map((p) => `${p.name} (${p.share}%): ${p.why}`).join(" | ")}`,
    "Posts:",
    ...o.posts.map((p) => `- ${label(p.platform)} ${p.creator}, ${p.date ? day(p.date) : "date unknown"}, ${p.views} ${p.metric ?? "views"}${p.beats ? `, ${p.beats}` : ""}: "${p.hook}"${full && p.why.length ? ` [${p.why.join(", ")}]` : ""} ${p.url ?? ""}`),
    o.note ?? "",
  ]
    .filter(Boolean)
    .join("\n");
}
