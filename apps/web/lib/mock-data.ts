import type { Platform } from "@/components/icons/brands";
import type { BrandProfile, NichePost, PlanItem } from "@relay/shared/schemas";

export type { NichePost, PlanItem } from "@relay/shared/schemas";

export type Competitor = { id: string; handle: string; name: string; platform: Platform; followers: string; hue: [string, string] };

export const COMPETITORS: Competitor[] = [
  { id: "c-pomo", handle: "@pomo.club", name: "Pomo Club", platform: "tiktok", followers: "214k", hue: ["#FFB547", "#FF6B3D"] },
  { id: "c-deep", handle: "@deepwork.daily", name: "Deepwork Daily", platform: "instagram", followers: "96k", hue: ["#5B5BF6", "#A35BF6"] },
  { id: "c-mira", handle: "@studywithmira", name: "Study with Mira", platform: "tiktok", followers: "1.2M", hue: ["#19C29B", "#0EA5E9"] },
];


export const NICHE: NichePost[] = [
  { id: "n1", creator: "@studywithmira", platform: "tiktok", views: "3.4M", viewsN: 3.4, er: "11.2%", hook: "I studied 6 hours and only focused for 41 minutes", why: ["Confession hook", "Real numbers", "Ends on the fix"], length: "0:23", bg: ["#FFD6A5", "#FF8FA3"], h: 300 },
  { id: "n2", creator: "@pomo.club", platform: "tiktok", views: "1.9M", viewsN: 1.9, er: "8.7%", hook: "POV: your timer is judging you", why: ["POV format", "Object as character"], length: "0:14", bg: ["#C3B8FF", "#7C6CF2"], h: 230 },
  { id: "n3", creator: "@deepwork.daily", platform: "instagram", views: "880k", viewsN: 0.88, er: "6.1%", hook: "The 3‑block day that replaced my to‑do list", why: ["Carousel", "Saves bait", "Framework"], length: "8 slides", bg: ["#B8F2E6", "#5ED0B5"], h: 270 },
  { id: "n4", creator: "@studywithmira", platform: "tiktok", views: "1.1M", viewsN: 1.1, er: "9.4%", hook: "Things that ended my phone addiction (no apps)", why: ["Listicle", "Contrarian"], length: "0:31", bg: ["#FFE29A", "#FFB547"], h: 210 },
  { id: "n5", creator: "@pomo.club", platform: "instagram", views: "640k", viewsN: 0.64, er: "5.3%", hook: "Rate my desk setup for deep work", why: ["Comment bait", "Aesthetic"], length: "0:19", bg: ["#E3E3FF", "#9AA8FF"], h: 290 },
  { id: "n6", creator: "@deepwork.daily", platform: "facebook", views: "410k", viewsN: 0.41, er: "4.0%", hook: "Why 25 minutes is the wrong number", why: ["Myth‑busting", "Authority"], length: "0:48", bg: ["#FFC2D1", "#F25CA2"], h: 240 },
];

export { DAYS as PLAN_DAYS } from "@relay/shared/schemas";

export const PLAN: PlanItem[] = [
  { id: "p1", day: "Mon", time: "8:30", platform: "tiktok", format: "Reel 0:20", title: "I timed my 'productive' day", status: "ready" },
  { id: "p2", day: "Mon", time: "18:00", platform: "instagram", format: "Carousel", title: "3 blocks > 30 tasks", status: "draft" },
  { id: "p3", day: "Tue", time: "12:00", platform: "facebook", format: "Video 0:45", title: "Why 25 min is wrong", status: "draft" },
  { id: "p4", day: "Wed", time: "8:30", platform: "tiktok", format: "POV 0:12", title: "POV: Tempo caught you scrolling", status: "draft" },
  { id: "p5", day: "Thu", time: "19:00", platform: "instagram", format: "Reel 0:25", title: "Desk reset in 60s", status: "draft" },
  { id: "p6", day: "Fri", time: "9:00", platform: "tiktok", format: "Reel 0:30", title: "Weekly focus receipt", status: "draft" },
  { id: "p7", day: "Sat", time: "11:00", platform: "instagram", format: "Story ×4", title: "Poll: your worst distraction", status: "draft" },
];

export type Scene = { caption: string; sub: string; bg: [string, string, string] };

export const VIDEO = {
  title: "I timed my ‘productive’ day",
  model: "Veo 3",
  duration: 20,
  scenes: [
    { caption: "I worked 8 hours today.", sub: "0:00 – hook", bg: ["#1F1B2D", "#5B5BF6", "#F25CA2"] },
    { caption: "Real focus: 47 minutes.", sub: "0:04 – the twist", bg: ["#2B1B1B", "#FF6B3D", "#FFB547"] },
    { caption: "Tempo plans the blocks for you.", sub: "0:09 – product", bg: ["#0E2A25", "#19C29B", "#B8F2E6"] },
    { caption: "Day 2: 3h 12m of deep work.", sub: "0:14 – payoff", bg: ["#16163A", "#7C6CF2", "#C3B8FF"] },
  ] as Scene[],
};

export const CRITIQUE = {
  file: "launch-teaser-v3.mp4",
  duration: 34,
  score: 72,
  rubric: [
    { label: "Hook (0–3s)", score: 58, grade: "C+", note: "Logo first. Viewers decide in 1.5s — open on the problem." },
    { label: "Pacing", score: 81, grade: "B+", note: "Good cuts every ~2s. Middle dips at 0:14–0:19." },
    { label: "Captions", score: 64, grade: "C+", note: "Burned‑in captions sit in TikTok's UI safe zone. Move up 12%." },
    { label: "Audio", score: 88, grade: "A−", note: "Trending sound fits. Voice slightly quiet under music." },
    { label: "Call to action", score: 70, grade: "B−", note: "CTA arrives at 0:31 — after 60% of viewers have left." },
  ],
  notes: [
    { t: 0, kind: "fix" as const, text: "Cut the 1.8s logo intro — start on the line ‘I lost 3 hours today’." },
    { t: 6, kind: "keep" as const, text: "Screen recording + face cam split works. Keep it." },
    { t: 15, kind: "fix" as const, text: "Energy drop. Trim 4s of settings walkthrough." },
    { t: 22, kind: "try" as const, text: "Try a text punch‑in: ‘3h 12m’ on screen, big." },
    { t: 31, kind: "fix" as const, text: "Move CTA to 0:18, repeat it at the end." },
  ],
};

/**
 * Brand profiles for the two sample projects. Their domains are placeholders (the real tempo.so is a
 * different product), so they ship with a profile and the agent never needs to read the site.
 */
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
