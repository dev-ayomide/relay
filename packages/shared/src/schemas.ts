/**
 * Shapes shared by the server (tool outputs, stream parts) and the browser (cards, canvas).
 * Every value that crosses the network is described here once, as a Zod schema.
 */
import { z } from "zod";

export const PLATFORM = z.enum(["instagram", "tiktok", "facebook"]);
/** Where research can read public posts from. Wider than PLATFORM: Relay reads YouTube and Bluesky but doesn't post there. */
export const SOURCE = z.enum(["tiktok", "youtube", "bluesky", "instagram"]);
export type Source = z.infer<typeof SOURCE>;
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/*
 * Length limits on model-filled schemas are generous on purpose: Meta's structured output enforces
 * `maxLength` by cutting the string mid-word. The wanted length goes in `.describe()`; the limit is
 * only a safety net (and still bounds what a browser can send back).
 */

/* ---------------- brand ---------------- */

export const brandProfileSchema = z.object({
  name: z.string().min(1).max(80).describe("Product or company name"),
  tagline: z.string().max(240).describe("One line, under 15 words: what it is and who it's for"),
  summary: z.string().max(1200).describe("2-3 sentences on the product, its audience and what makes it different"),
  audience: z.array(z.string().max(100)).min(2).max(5).describe("2-4 audience segments, each 2-4 words, e.g. 'Remote engineers'"),
  tone: z.array(z.string().max(40)).min(2).max(4).describe("2-4 voice adjectives, one word each, e.g. 'Calm'"),
  pillars: z.array(z.string().max(160)).min(3).max(5).describe("3-5 content pillars, each under 8 words"),
  hashtags: z.array(z.string().regex(/^[A-Za-z0-9_]+$/).max(60)).min(2).max(6).describe("3-6 niche hashtags without '#' that the audience already follows"),
});
export type BrandProfile = z.infer<typeof brandProfileSchema>;

/**
 * The same profile as it comes back from a browser: saved earlier, possibly under older rules.
 * Only size limits apply, and an unreadable profile is dropped (the agent re-reads the site)
 * instead of failing the whole request.
 */
const storedProfileSchema = z.object({
  name: z.string().max(80),
  tagline: z.string().max(240),
  summary: z.string().max(1200),
  audience: z.array(z.string().max(100)).max(5),
  tone: z.array(z.string().max(40)).max(4),
  pillars: z.array(z.string().max(160)).max(5),
  hashtags: z.array(z.string().max(60)).max(6),
});

/** What the browser sends about the open project with every agent request. */
export const projectContextSchema = z.object({
  id: z.string().max(80),
  name: z.string().max(80),
  url: z.string().max(300),
  tagline: z.string().max(300),
  connected: z.array(PLATFORM).max(3),
  profile: storedProfileSchema.optional().catch(undefined),
  goals: z.object({ aims: z.array(z.string().max(80)).max(4), perWeek: z.number().int().min(1).max(14) }).optional().catch(undefined),
  /** The calendar as the user last edited it. Dropped (not fatal) if it doesn't validate. */
  calendar: z
    .array(z.object({ day: z.enum(DAYS), time: z.string().max(8), platform: PLATFORM, format: z.string().max(60), title: z.string().max(160) }))
    .max(14)
    .optional()
    .catch(undefined),
  /** Hard rules from the user (the rules block and their own constraints), for every prompt that writes. */
  rules: z.array(z.string().max(500)).max(40).optional().catch(undefined),
});
export type ProjectContext = z.infer<typeof projectContextSchema>;

/* ---------------- plan ---------------- */

export const planItemSchema = z.object({
  id: z.string(),
  day: z.enum(DAYS),
  time: z.string().regex(/^\d{1,2}:\d{2}$/).describe("Local time, 24h, e.g. 8:30 or 18:00"),
  platform: PLATFORM,
  format: z.string().max(60).describe("Short, e.g. 'Reel 0:20', 'Carousel', 'Story x4'"),
  title: z.string().max(160).describe("Working title of the post, under 10 words"),
  status: z.enum(["draft", "ready", "scheduled"]),
});
export type PlanItem = z.infer<typeof planItemSchema>;

/* ---------------- niche research ---------------- */

export const nichePostSchema = z.object({
  id: z.string(),
  creator: z.string(),
  platform: SOURCE,
  /** The headline count, formatted: views where the platform shares them, else likes (see `metric`). */
  views: z.string(),
  /** That count in millions, for bar widths. */
  viewsN: z.number(),
  metric: z.enum(["views", "likes"]).optional(),
  er: z.string(),
  hook: z.string(),
  why: z.array(z.string()).max(4),
  length: z.string(),
  bg: z.tuple([z.string(), z.string()]),
  h: z.number(),
  cover: z.string().url().optional(),
  url: z.string().url().optional(),
  /** TikTok or YouTube video id, used for the embedded player. */
  videoId: z.string().optional(),
  /** When it was posted (ISO). */
  date: z.string().optional(),
  /** How far it beat the account's normal, e.g. "12× their usual". */
  beats: z.string().optional(),
  /** What "normal" was: the account's own recent posts, or what's typical for its follower count. */
  basis: z.enum(["account", "followers"]).optional(),
});
export type NichePost = z.infer<typeof nichePostSchema>;

export const nichePatternSchema = z.object({
  name: z.string().max(80).describe("2-4 words"),
  share: z.number().min(0).max(100).describe("Percent of top posts that use it"),
  why: z.string().max(300).describe("One short sentence"),
});
export type NichePattern = z.infer<typeof nichePatternSchema>;

/* ---------------- video ---------------- */

/** A video Relay made. Only the render's id is kept; its URL is fetched fresh (it expires). */
export const renderedVideoSchema = z.object({
  jobId: z.string(),
  title: z.string(),
  caption: z.string(),
  seconds: z.number(),
  status: z.enum(["done", "rendering", "error"]),
});
export type RenderedVideo = z.infer<typeof renderedVideoSchema>;

/** A review of a video: Spark's judgement, grounded in SAM's measurements when it found the subject. */
export const reviewSchema = z.object({
  source: z.object({ kind: z.enum(["render", "upload"]), id: z.string(), name: z.string() }),
  score: z.number().min(0).max(100),
  summary: z.string(),
  rubric: z.array(z.object({ label: z.string(), score: z.number().min(0).max(100), note: z.string() })),
  fixes: z.array(z.object({ at: z.number().min(0), kind: z.enum(["fix", "keep", "try"]), text: z.string() })),
  tracking: z
    .object({ concept: z.string(), firstSeenSec: z.number().nullable(), onScreenPct: z.number(), sizePct: z.number() })
    .optional(),
});
export type Review = z.infer<typeof reviewSchema>;

/* ---------------- canvas ---------------- */

export const ACTION_KINDS = ["scout", "plan", "create", "publish", "critique", "captions", "report", "answer", "read", "memory"] as const;

/** Small preview a node can carry so the canvas shows real results, not placeholders. */
export const nodeDataSchema = z.object({
  posts: z.array(nichePostSchema).max(8).optional(),
  plan: z.array(planItemSchema.pick({ day: true, platform: true })).max(14).optional(),
  hooks: z.array(z.string()).max(5).optional(),
  /** What a memory step saved or found, as short lines. */
  memories: z.array(z.string().max(200)).max(4).optional(),
  video: z.object({ jobId: z.string() }).optional(),
  review: z.object({ score: z.number(), rubric: z.array(z.object({ label: z.string(), score: z.number() })).max(4) }).optional(),
  insights: z
    .array(z.object({ platform: PLATFORM, handle: z.string(), followers: z.number().optional(), views: z.number().optional(), interactions: z.number(), trend: z.number().optional() }))
    .max(3)
    .optional(),
});

/** One canvas node, streamed as a `data-node` part. A later part with the same id replaces it. */
export const nodePartSchema = z.object({
  id: z.string(),
  action: z.enum(ACTION_KINDS),
  title: z.string(),
  detail: z.string(),
  status: z.enum(["running", "done", "error"]),
  progress: z.number().min(0).max(1).optional(),
  /** The tool call that owns this node, so the chat can link to it. */
  call: z.string().optional(),
  data: nodeDataSchema.optional(),
});
export type NodePart = z.infer<typeof nodePartSchema>;
