
/**
 * Server environment, read in one place. Every key is optional: a feature whose key is missing
 * reports itself as unavailable instead of crashing the app.
 */
const read = (k: string) => {
  const v = process.env[k]?.trim();
  return v ? v : undefined;
};

const isProd = process.env.NODE_ENV === "production";

export const env = {
  isProd,
  port: Number(read("PORT") ?? 4000),
  /** Neon, through its connection pooler. */
  databaseUrl: read("DATABASE_URL"),
  /** The web app's address: OAuth callbacks come back to it, and it serves the sample reel. */
  appUrl: (read("APP_URL") ?? "http://localhost:3000").replace(/\/$/, ""),
  /** Other exact origins allowed to send state-changing requests, comma-separated (e.g. a preview URL). */
  extraOrigins: (read("ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean),
  metaKey: read("META_MUSE_API_KEY"),
  /** Contributor models are much cheaper, but Meta may train on their inputs. */
  museContributor: read("MUSE_CONTRIBUTOR") !== "false",
  jinaKey: read("JINA_API_KEY"),
  /** Voyage embeddings for memory search. Without it, search is keyword-only. */
  voyageKey: read("VOYAGE_API_KEY"),
  /** Keys made in MongoDB Atlas use https://ai.mongodb.com; keys from the Voyage dashboard use the default. */
  voyageUrl: (read("VOYAGE_BASE_URL") ?? "https://api.voyageai.com").replace(/\/$/, ""),
  /** deAPI: image-to-video rendering. */
  deapiKey: read("DEAPI") ?? read("DEAPI_API_KEY"),
  /** ElevenLabs text-to-speech (voiceovers with word timings). */
  elevenlabsKey: read("ELEVENLABS_API_KEY") ?? read("ELEVENLABS_API_KEY_BACKUP"),
  elevenlabsVoice: read("ELEVENLABS_VOICE_ID") ?? "JBFqnCBsd6RMkjVDRZzb",
  /** Vercel Blob: lets the browser upload review videos directly (past the 4.5 MB function body limit). */
  blobToken: read("BLOB_READ_WRITE_TOKEN"),
  apifyToken: read("APIFY_TOKEN"),
  /** YouTube Data API: 10,000 units a day; a search costs 100, a lookup 1. */
  youtubeKey: read("YOUTUBE_API_KEY"),
  /** Signs the per-visitor usage cookie. */
  usageSecret: read("APPROVAL_SECRET") ?? read("SESSION_SECRET"),
  /** Signs tool approvals, so a browser can't send back a forged "approved". */
  approvalSecret: read("APPROVAL_SECRET"),
  /** Encrypts the cookie that holds the visitor's social tokens. */
  sessionSecret: read("SESSION_SECRET"),

  meta: {
    appId: read("META_APP_ID"),
    appSecret: read("META_APP_SECRET"),
    /** Facebook Login for Business configurations (they carry the permissions asked for). */
    fbConfigId: read("META_FB_CONFIG_ID"),
    igConfigId: read("META_IG_CONFIG_ID"),
  },

  /**
   * Platforms allowed to really publish. Empty by default: nothing posts until you opt in,
   * e.g. PUBLISH_ALLOW=facebook. A platform not listed is refused before the user is even asked.
   */
  /** TikTok Login Kit + Content Posting API (developers.tiktok.com). */
  tiktok: { clientKey: read("TIKTOK_CLIENT_KEY"), clientSecret: read("TIKTOK_CLIENT_SECRET"), scopes: read("TIKTOK_SCOPES") ?? "user.info.basic,video.publish" },
  publishAllow: new Set((read("PUBLISH_ALLOW") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)),

  /**
   * Development only: connect with tokens from .env instead of the Facebook login dialog, so the
   * flows can be exercised without signing in. Never used in production.
   */
  testAccounts:
    !isProd && read("META_USE_TEST_ACCOUNTS") !== "false"
      ? {
          facebook: read("FB_PAGE_TOKEN") ? { pageId: read("FB_PAGE_ID"), token: read("FB_PAGE_TOKEN")! } : undefined,
          instagram: read("IG_TEST_TOKEN") && read("IG_TEST_USER_ID") ? { userId: read("IG_TEST_USER_ID")!, token: read("IG_TEST_TOKEN")! } : undefined,
        }
      : {},
};

/** Secrets production can't run safely without. Checked once at boot, so a bad deploy fails loudly. */
export function assertProductionEnv() {
  if (!isProd) return;
  const missing = ["APP_URL", "APPROVAL_SECRET", "SESSION_SECRET", "META_MUSE_API_KEY", "DATABASE_URL"].filter((k) => !read(k));
  if (missing.length) throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
}
