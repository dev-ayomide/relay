import { generateText, Output, tool } from "ai";
import { z } from "zod";
import { brandBrief } from "../instructions";
import { canvasNode, runOnNode } from "../canvas";
import { CALL, modelFor } from "@/ai/models";
import type { ToolContext } from "./context";
import { AppError, reportError } from "@/http/errors";
import { analyze, describe, label, nicheBenchmark, versusNiche, type AccountData, type InsightPlatform, type InsightsOutput } from "@relay/shared/insights";
import { ResearchService } from "@/modules/research/service";
import { normalizeHandle, profileTikToks } from "@/integrations/sources/tiktok-scraper";
import { facebookPosts, instagramPosts } from "@/integrations/social/meta";
import { tiktokPosts } from "@/integrations/social/tiktok";

/**
 * get_performance: how recent posts are really doing, each against the account's own normal and
 * the niche on the same platform. Reads each linked account with the user's own login (Facebook
 * Page, Instagram, TikTok) and/or any public TikTok profile through Apify, measures cadence,
 * medians, the week's trend and the posts far from normal (@relay/shared/insights), compares them
 * with the latest niche research, and has Ember turn the numbers into next steps.
 */

const PLATFORMS = ["facebook", "instagram", "tiktok"] as const;
const research = new ResearchService();

const advice = z.object({
  headline: z.string().max(140).describe("One sentence: the single most important thing these numbers say, with a number"),
  takeaways: z.array(z.string().max(220)).min(1).max(3).describe("What's working and what isn't, each grounded in a number above"),
  next: z.array(z.string().max(160)).min(1).max(3).describe("Concrete next posts or changes, in the brand's voice"),
});

export const getPerformance = (ctx: ToolContext) => {
  const { writer, project, accounts } = ctx;
  return tool({
    description:
      "Report how posts are really performing: reads the linked Facebook Page, Instagram and TikTok accounts, and/or any public TikTok profile " +
      "(the user's own, or a competitor's to compare). Puts each post against the account's own normal (the latest post, and any far above or below it), " +
      "and the account against its niche on the same platform from recent research. Also measures cadence, the week's trend and best/worst posts.",
    inputSchema: z.object({
      handle: z.string().max(100).optional().describe("A public TikTok handle or profile URL to read, e.g. @brand. Use when the user names one, or when no account is linked."),
      platforms: z.array(z.enum(PLATFORMS)).max(3).optional().describe("Only these linked accounts. Defaults to every linked account."),
    }),
    execute: async ({ handle, platforms }, { toolCallId, abortSignal }): Promise<InsightsOutput> => {
      const linked = PLATFORMS.filter((p) => accounts[p] && (!platforms?.length || platforms.includes(p)));
      const publicHandle = handle ? normalizeHandle(handle) : "";
      const title = linked.length ? (publicHandle ? `Your posts vs @${publicHandle}` : "How your posts are doing") : publicHandle ? `How @${publicHandle} is doing` : "How your posts are doing";
      const node = canvasNode(writer, { action: "report", title, call: toolCallId });
      if (handle && !publicHandle) throw new AppError("bad_request", `"${handle}" doesn't look like a TikTok handle.`);
      // A public handle for an account that's also linked adds nothing; the linked read has more.
      const jobs: { what: string; platform: InsightPlatform; run: () => Promise<AccountData> }[] = linked.map((p) => ({ what: `${label(p)} (linked)`, platform: p, run: () => readLinked(p, ctx, abortSignal) }));
      if (publicHandle) jobs.push({ what: `@${publicHandle} on TikTok`, platform: "tiktok", run: () => readPublic(publicHandle, abortSignal) });

      node.start(jobs.length ? `Reading ${jobs.map((j) => j.what).join(", ")}` : "Looking for accounts");
      return runOnNode(node, async () => {
        if (!jobs.length)
          throw new AppError("bad_request", "There's no linked account to read. Link Facebook, Instagram or TikTok, or give me a public TikTok handle (yours or a competitor's).");

        const tags = project.profile?.hashtags.slice(0, 3) ?? [];
        const wanted = [...new Set(jobs.map((j) => j.platform))];
        const [settled, niches] = await Promise.all([
          Promise.allSettled(jobs.map((j) => j.run())),
          Promise.all(wanted.map(async (p) => [p, tags.length ? await research.latestForHashtags(tags, p).catch(() => undefined) : undefined] as const)),
        ]);
        abortSignal?.throwIfAborted();

        const data: AccountData[] = [];
        const skipped: InsightsOutput["skipped"] = [];
        settled.forEach((r, i) => (r.status === "fulfilled" ? data.push(r.value) : skipped.push({ what: jobs[i].what, why: reportError(`Reading ${jobs[i].what} failed`, r.reason).message })));
        if (!data.length) throw new AppError("upstream", `Couldn't read any account. ${skipped.map((s) => `${s.what}: ${s.why}`).join(" ")}`);

        // Missing counts were left out of the research, not zeroed; a benchmark only uses posts with views.
        const benchmarks: InsightsOutput["benchmarks"] = {};
        for (const [p, niche] of niches) {
          const b = niche && nicheBenchmark(niche.posts.filter((x) => x.counts.views !== undefined).map((x) => ({ views: x.counts.views!, likes: x.counts.likes ?? 0, comments: x.counts.comments ?? 0, shares: x.counts.shares ?? 0 })));
          if (b) benchmarks[p] = b;
        }
        const stats = data.map((d) => {
          const s = analyze(d);
          const vs = versusNiche(s, benchmarks[s.platform]);
          return vs && (vs.views !== undefined || vs.engagement !== undefined) ? { ...s, niche: vs } : s;
        });
        node.step(`Read ${stats.reduce((n, s) => n + s.posts, 0)} posts · comparing`, 0.7);

        const noNiche = wanted.filter((p) => !benchmarks[p]);
        const facts = [
          ...stats.map((s) => describe(s, benchmarks[s.platform])),
          noNiche.length ? `No niche research from the last week for ${noNiche.map(label).join(" or ")}, so those accounts aren't compared with their niche.` : "",
        ]
          .filter(Boolean)
          .join("\n\n");
        const { output } = await generateText({
          ...CALL,
          model: modelFor("subtask"),
          abortSignal,
          output: Output.object({ schema: advice }),
          system:
            `You are a social media analyst for this brand.\n${brandBrief(project)}\n` +
            "Use only the numbers given. Don't invent metrics (there are no reach or watch-time numbers unless listed). " +
            "Judge each post against its own account's normal first, then the niche. Name the latest post's result in plain words. " +
            "If an account has few or no posts, say that plainly and focus on what to post first.",
          prompt: `${facts}${skipped.length ? `\n\nCouldn't read: ${skipped.map((s) => `${s.what} (${s.why})`).join("; ")}` : ""}`,
        });

        const main = stats[0];
        node.done(output.headline, {
          insights: stats.slice(0, 3).map((s) => ({ platform: s.platform, handle: s.handle, followers: s.followers, views: s.medianViews, interactions: s.medianInteractions, trend: s.trend })),
        });
        return {
          summary: `${output.headline} ${output.takeaways.join(" ")}`.slice(0, 600),
          accounts: stats,
          ...(Object.keys(benchmarks).length ? { benchmarks } : {}),
          headline: output.headline || `${main.handle}: ${main.posts} posts read`,
          takeaways: output.takeaways,
          next: output.next,
          skipped,
        };
      });
    },
  });
};

/** A linked account's recent posts and numbers, read with the user's own login. Also used by the Measure job. */
export async function readLinked(p: InsightPlatform, { accounts, freshTikTok }: Pick<ToolContext, "accounts" | "freshTikTok">, signal?: AbortSignal): Promise<AccountData> {
  if (p === "facebook") {
    const a = accounts.facebook!;
    const r = await facebookPosts(a.pageId, a.token, signal);
    return { platform: p, handle: r.name, source: "linked", followers: r.followers, posts: r.posts, note: "Facebook gives reactions, comments and shares; view counts need the read_insights permission." };
  }
  if (p === "instagram") {
    const a = accounts.instagram!;
    const r = await instagramPosts(a.userId, a.token, signal);
    return { platform: p, handle: r.name, source: "linked", followers: r.followers, posts: r.posts };
  }
  const account = await freshTikTok(signal);
  const r = await tiktokPosts(account.token, signal);
  return {
    platform: p,
    handle: r.name ?? account.name,
    source: "linked",
    followers: r.followers,
    posts: r.posts,
    note: r.missing.length ? `The TikTok login didn't grant ${r.missing.join(" and ")}, so ${r.missing.includes("video.list") ? "videos" : "follower counts"} couldn't be read.` : undefined,
  };
}

async function readPublic(handle: string, signal?: AbortSignal): Promise<AccountData> {
  const posts = await profileTikToks(handle, { count: 20, signal });
  if (!posts.length) throw new AppError("upstream", `@${handle} has no public TikToks (or the account is private).`, { retryable: false });
  return {
    platform: "tiktok",
    handle: `@${handle}`,
    source: "public",
    followers: posts.find((p) => p.followers !== undefined)?.followers,
    posts: posts.map((p) => ({ id: p.id, caption: p.caption, at: p.at, url: p.url, cover: p.cover, views: p.views, likes: p.likes, comments: p.comments, shares: p.shares, saves: p.saves })),
  };
}
