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
 * only a safety net (and still bounds what a browser can send back). Its strict mode also needs
 * every field required, so model-filled fields are never `.optional()`: "empty if none" instead.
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
    .array(z.object({ id: z.string().max(80).optional(), day: z.enum(DAYS), time: z.string().max(8), platform: PLATFORM, format: z.string().max(60), title: z.string().max(160), caption: z.string().max(2200).optional(), status: z.string().max(20).optional() }))
    .max(14)
    .optional()
    .catch(undefined),
  /** Hard rules from the user (the rules block and their own constraints), for every prompt that writes. */
  rules: z.array(z.string().max(500)).max(40).optional().catch(undefined),
});
export type ProjectContext = z.infer<typeof projectContextSchema>;

/* ---------------- plan ---------------- */

/** How a calendar post goes out on Instagram. */
export const instagramSettingsSchema = z.object({
  type: z.enum(["feed", "carousel", "reel", "story"]).optional(),
  firstComment: z.string().max(2200).optional(),
  location: z.string().max(100).optional(),
  alt: z.string().max(1000).optional(),
});
/** How a calendar post goes out on TikTok: who can watch, and what people may do with it. */
export const tiktokSettingsSchema = z.object({
  privacy: z.enum(["everyone", "friends", "only_me"]).optional(),
  comments: z.boolean().optional(),
  duet: z.boolean().optional(),
  stitch: z.boolean().optional(),
});

/** What the server did with an approved calendar post. */
export const POST_STATUSES = ["scheduled", "posting", "published", "draft", "processing", "failed", "unsure", "cancelled"] as const;
export const scheduledPostSchema = z.object({
  id: z.string(),
  /** ISO time it goes (or went) out. */
  at: z.string(),
  status: z.enum(POST_STATUSES),
  url: z.string().optional(),
  error: z.string().max(500).optional(),
});
export type ScheduledPost = z.infer<typeof scheduledPostSchema>;

export const planItemSchema = z.object({
  id: z.string(),
  day: z.enum(DAYS),
  time: z.string().regex(/^\d{1,2}:\d{2}$/).describe("Local time, 24h, e.g. 8:30 or 18:00"),
  platform: PLATFORM,
  format: z.string().max(60).describe("Short, e.g. 'Reel 0:20', 'Carousel', 'Story x4'"),
  title: z.string().max(160).describe("Working title of the post, under 10 words"),
  status: z.enum(["draft", "ready", "scheduled", "posted"]),
  /** Set once the user approved posting it at a time: the server's post, which the calendar can cancel or send now. */
  post: scheduledPostSchema.optional(),
  /** The words that go with the post on its platform. */
  caption: z.string().max(2200).optional().describe("The caption as it will be posted: hook first, then the point, then a few hashtags"),
  /** Posts that are the same idea on several platforms share a group, so the editor shows them as tabs. */
  group: z.string().max(120).optional(),
  /** This version has its own caption, so changes to the group's shared caption leave it alone. */
  ownCaption: z.boolean().optional(),
  instagram: instagramSettingsSchema.optional(),
  tiktok: tiktokSettingsSchema.optional(),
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

/* ---------------- briefs and drafts ---------------- */

export const CONTENT_FORMAT = z.enum(["video", "carousel", "post"]);
export type ContentFormat = z.infer<typeof CONTENT_FORMAT>;

/**
 * What a post is for, before any words are written. `signal` is the one thing the post should earn
 * (Instagram names watch time, likes and sends as its top signals); `metric` and `target` are the
 * number it should move.
 */
export const briefSchema = z.object({
  topic: z.string().max(300).describe("What the post is about, in a few words"),
  platform: PLATFORM,
  format: CONTENT_FORMAT,
  audience: z.string().max(300).describe("Who exactly it's for, in one line: a person in a moment, not a demographic"),
  promise: z.string().max(300).describe("The one thing the viewer gets, in one sentence"),
  proof: z
    .array(z.object({ text: z.string().max(400), source: z.enum(["research", "site", "source", "memory", "user"]) }))
    .max(6)
    .describe("Facts the post may lean on, each from the notes, the brand or the user. Never invented"),
  signal: z.enum(["watch", "like", "send"]).describe("watch: hold attention; like: earn a like or save; send: worth sending to a friend"),
  metric: z.string().max(80).describe("The number this post should move, e.g. '3-second hold', 'saves', 'shares'"),
  target: z.string().max(200).describe("What good looks like for that number, against the account's normal if known"),
  avoid: z.array(z.string().max(200)).max(6).describe("Brand rules and things this post must not do"),
});
export type Brief = z.infer<typeof briefSchema>;

/**
 * One angle on a brief. `parts` are a video's beats (on-screen text plus what's said), a carousel's
 * slides, or a post's paragraphs. `claims` lists every factual claim with the brief proof it rests on.
 */
export const draftSchema = z.object({
  angle: z.string().max(80).describe("2-4 words naming the idea, e.g. 'The confession'"),
  idea: z.string().max(300).describe("One sentence: why this angle should work"),
  experiment: z.boolean().describe("True for the one angle that tries something new rather than a known pattern"),
  hook: z.string().max(200).describe("The first line or first frame, at most 10 words"),
  parts: z
    .array(z.object({ text: z.string().max(600).describe("On-screen text, slide text or paragraph"), say: z.string().max(600).describe("Video only: the voiceover for this beat. Empty for slides and posts") }))
    .min(1)
    .max(12),
  caption: z.string().max(2600),
  hashtags: z.array(z.string().max(60)).max(10),
  claims: z.array(z.object({ text: z.string().max(300), proof: z.string().max(400).describe("The brief proof this rests on, quoted. Empty if none") })).max(8),
});
export type Draft = z.infer<typeof draftSchema>;

export const CHECK_IDS = ["length", "safe_zone", "brand", "repeat", "claims", "voice"] as const;
export type CheckId = (typeof CHECK_IDS)[number];
export type Check = { id: CheckId; ok: boolean; note?: string };

/** A draft after the checks in code and the critic. */
export type CheckedDraft = Draft & { checks: Check[]; score: number; fixes: string[] };

/* ---------------- carousels and images ---------------- */

export const MEDIA_SET_ID = /^ms_[A-Za-z0-9]{16,32}$/;
export const isMediaSetId = (id: string) => MEDIA_SET_ID.test(id);

/** A carousel or a single image Relay made: finished PNGs in Blob storage, made without a browser. */
export const mediaSetSchema = z.object({
  id: z.string().regex(MEDIA_SET_ID),
  kind: z.enum(["carousel", "image"]),
  title: z.string().max(160),
  caption: z.string().max(2600),
  slides: z.array(z.object({ url: z.string().url(), text: z.string().max(600) })).min(1).max(10),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  createdAt: z.string(),
});
export type MediaSet = z.infer<typeof mediaSetSchema>;

/* ---------------- sources ---------------- */

/**
 * What read_source keeps from an article, changelog, doc or file: facts quoted word for word from
 * it (so a brief can use them as proof), dated product updates, and post ideas.
 */
export const sourceDigestSchema = z.object({
  title: z.string().max(200),
  kind: z.enum(["article", "changelog", "docs", "announcement", "other"]),
  summary: z.string().max(600).describe("Two or three sentences: what it says that matters for the brand's social posts"),
  facts: z
    .array(z.object({ text: z.string().max(300).describe("The fact, in one plain sentence"), quote: z.string().max(400).describe("The exact words in the source it rests on, copied character for character") }))
    .max(8)
    .describe("Numbers, launches, features and results worth posting about. Only what the source says"),
  updates: z.array(z.object({ what: z.string().max(200), date: z.string().max(40).describe("As the source gives it; empty if none") })).max(8).describe("For a changelog or announcement: what shipped, newest first. Empty otherwise"),
  ideas: z.array(z.string().max(200)).max(3).describe("Post ideas this source makes possible, one line each"),
});
export type SourceDigest = z.infer<typeof sourceDigestSchema>;
export type SourceDoc = SourceDigest & { url?: string; name: string; readAt: string };

/* ---------------- assets ---------------- */

/**
 * A real picture the product owns: an image the user uploaded, a screenshot of its site, or slides
 * Relay already made. Kept as an artifact (type 'asset'); `id` is that artifact's id.
 */
export const assetSchema = z.object({
  id: z.string(),
  kind: z.enum(["screenshot", "photo", "graphic"]),
  source: z.enum(["upload", "site", "made"]),
  url: z.string().url(),
  title: z.string().max(160),
  description: z.string().max(400),
  /** The site page a screenshot shows. */
  page: z.string().optional(),
  createdAt: z.string(),
});
export type Asset = z.infer<typeof assetSchema>;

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
export const checkSchema = z.object({ id: z.enum(CHECK_IDS), ok: z.boolean(), note: z.string().optional() });

/**
 * A review of a video, a carousel or image, a draft or pasted text. `at` on a fix is seconds for a
 * video, and the slide or paragraph number (1 = the hook, 0 = the caption) for everything else.
 */
export const reviewSchema = z.object({
  source: z.object({ kind: z.enum(["render", "upload", "set", "draft", "text"]), id: z.string(), name: z.string() }),
  score: z.number().min(0).max(100),
  summary: z.string(),
  rubric: z.array(z.object({ label: z.string(), score: z.number().min(0).max(100), note: z.string() })),
  fixes: z.array(z.object({ at: z.number().min(0), kind: z.enum(["fix", "keep", "try"]), text: z.string() })),
  tracking: z
    .object({ concept: z.string(), firstSeenSec: z.number().nullable(), onScreenPct: z.number(), sizePct: z.number() })
    .optional(),
  /** What the checks in code found, for anything that isn't a video. */
  checks: z.array(checkSchema).optional(),
  /** A carousel's or image's slides, to show beside the review. */
  slides: z.array(z.string().url()).max(10).optional(),
});
export type Review = z.infer<typeof reviewSchema>;
export const reviewUnit = (r: Pick<Review, "source">) => (r.source.kind === "render" || r.source.kind === "upload" ? "sec" : "part");

/* ---------------- canvas ---------------- */

export const ACTION_KINDS = ["scout", "plan", "create", "publish", "critique", "captions", "report", "answer", "read", "memory", "brief", "later"] as const;

/** Small preview a node can carry so the canvas shows real results, not placeholders. */
export const nodeDataSchema = z.object({
  posts: z.array(nichePostSchema).max(8).optional(),
  plan: z.array(planItemSchema.pick({ day: true, platform: true })).max(14).optional(),
  hooks: z.array(z.string()).max(5).optional(),
  /** What a memory step saved or found, as short lines. */
  memories: z.array(z.string().max(200)).max(4).optional(),
  video: z.object({ jobId: z.string() }).optional(),
  /** A carousel's first slides, or an image. */
  slides: z.array(z.string().url()).max(4).optional(),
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
