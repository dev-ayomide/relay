import type { BrandProfile } from "./schemas";

/**
 * What gets posted until Phase 4 renders real videos: a 6-second 9:16 sample Reel served from
 * /public. Shared by the publish tool (server) and the approval card (browser).
 */
export const SAMPLE_REEL_URL = "/media/sample-reel.mp4";

/** Example brands: the sample workspace in the browser, and the example project the seed script creates. */
export const SAMPLE_PROFILES: Record<string, BrandProfile> = {
  tempo: {
    name: "Tempo",
    tagline: "The focus timer that plans your deep work for you.",
    summary: "Tempo is a focus timer that turns a to-do list into planned deep-work blocks and shows how much real focus you got. Built for people whose work needs long stretches of concentration.",
    audience: ["Indie makers", "Students", "Remote engineers"],
    tone: ["Calm", "Witty", "No hype"],
    pillars: ["Deep work habits", "Focus myths, busted", "Honest focus numbers", "Desk and routine resets"],
    hashtags: ["deepwork", "studytok", "productivity"],
  },
  driftwood: {
    name: "Driftwood",
    tagline: "Small-batch coffee, delivered on your schedule.",
    summary: "Driftwood roasts small batches of specialty coffee and ships them on a subscription that fits how much you actually drink.",
    audience: ["Home baristas", "Remote workers", "Coffee gift buyers"],
    tone: ["Warm", "Curious", "Unpretentious"],
    pillars: ["Brewing at home", "Behind the roast", "Coffee origins", "Morning rituals"],
    hashtags: ["coffeetok", "homebarista", "specialtycoffee"],
  },
};
