import { PLATFORM_META, PLATFORMS } from "@/components/icons/brands";
import type { AgentRun } from "@/components/vendor/aicss/agent-runs/AgentRuns";
import type { BrowserToolName } from "@relay/shared/browser-tools";
import { COMPETITORS } from "@/lib/mock-data";
import type { ActionKind } from "@/lib/types";
import { newId } from "@/lib/runtime/ids";
import type { Runner } from "@/lib/runtime/runner";

/**
 * The scripted demo. Two jobs:
 *  1. Browser tools the real agent calls but that aren't real yet (video, posting, critique,
 *     insights): they draw their cards and canvas nodes and return a short summary to the agent.
 *  2. Offline mode, when the server has no model key: `routeIntent` picks actions from the text.
 * Each action returns a one-line summary of what happened.
 */

type Action = (r: Runner, text: string) => Promise<string>;

const ensureAccounts = async (r: Runner, why: string) => {
  if (r.getProject().connected.length) return;
  r.status("Waiting for an account…");
  await r.say(why);
  r.push({ kind: "connect", id: newId("cn"), reason: "posting" });
  await r.waitFor(() => r.getProject().connected.length > 0);
  await r.sleep(900);
  await r.say(`Thanks — ${r.getProject().connected.map((p) => PLATFORM_META[p].name).join(" and ")} linked. Carrying on.`);
};

const publishFlow = async (r: Runner, videoNode: string): Promise<string> => {
  const aid = newId("ap");
  r.push({ kind: "approval", id: aid });
  r.status("Waiting for your go‑ahead");
  const before = r.getChat()?.nodes.find((n) => n.id === videoNode)?.detail;
  r.setNode(videoNode, { status: "waiting", detail: "Waiting for your go‑ahead" });
  const answer = await r.waitApproval(aid);
  r.guard();
  r.setNode(videoNode, { status: "done", detail: before ?? "0:20 · 9:16, 4:5 and 1:1 cuts" });
  if (answer === "Not yet") {
    await r.say("No problem — it's saved in this chat. Say **post it** whenever you're ready.");
    return "The user chose not to post yet. The video is saved in this chat.";
  }
  await ensureAccounts(r, "I need at least one account to post to. Link one below and I'll carry on — I'll wait.");
  const now = answer.startsWith("Now");
  r.status(now ? "Posting…" : "Scheduling…");
  const pub = r.action("publish", now ? "Post everywhere" : "Schedule for Mon 8:30", "Sending to your accounts", videoNode);
  const targets = r.getProject().connected;
  targets.forEach((p) => r.addNode({ id: `${pub.id}-${p}`, kind: "platform", parent: pub.id, platform: p, status: "running", detail: now ? "Uploading…" : "Queuing…" }));
  await r.tools(
    targets.map((p, i) => ({
      via: p,
      fn: now ? "publish" : "schedule_post",
      title: `${now ? "Posting on" : "Scheduling on"} ${PLATFORM_META[p].name}`,
      args: { asset: p === "instagram" ? "4:5" : p === "facebook" ? "1:1" : "9:16", when: now ? "now" : "Mon 8:30" },
      result: now ? "Live" : "Queued",
      ms: 1300 + i * 450,
      node: `${pub.id}-${p}`,
      onDone: () => r.setNode(`${pub.id}-${p}`, { status: "done", detail: now ? "Live" : "Mon 8:30" }),
    })),
  );
  const names = targets.map((p) => PLATFORM_META[p].name).join(", ");
  pub.done(now ? `Live on ${targets.length} platform${targets.length > 1 ? "s" : ""}` : `Queued on ${targets.length}`);
  r.focus(pub.id);
  if (now) r.push({ kind: "posted", id: newId("po") });
  else await r.say("Scheduled for Monday 8:30 — your audience's best window. I'll tell you how it does.");
  return now ? `Demo: posted on ${names} after the user approved.` : `Demo: scheduled for Monday 8:30 on ${names} after the user approved.`;
};

/** Script, shots, voiceover, captions: draws the video node and card. Returns the node id. */
const makeVideo = async (r: Runner): Promise<string> => {
  r.status("Making a video…");
  const a = r.action("create", "Make a video", "Writing the script");
  await r.think([
    "Use the top pattern: a confession hook — ‘I timed my productive day’.",
    "A realistic desk scene renders best on Veo 3; Kling is faster but weak on on‑screen text.",
    "Calm, dry voice to match the brand. Captions above TikTok's UI safe zone.",
  ]);
  await r.tools([{ via: "core", fn: "write_script", title: "Writing the script", args: { hook: "confession", length: "20s", tone: "calm, witty" }, result: "4 beats · 52 words", ms: 1200, node: a.id }]);
  a.step("Rendering 4 shots", 0);
  await r.tools([
    { via: "veo", fn: "generate_video", title: "Rendering 4 shots", args: { model: "veo-3", aspect: "9:16", shots: 4 }, result: "4 clips · 20.4s · 1080×1920", ms: 4000, progressive: true, node: a.id, onTick: (p) => a.step(`Rendering 4 shots · ${Math.round(p * 100)}%`, p) },
    { via: "voice", fn: "voiceover", title: "Recording the voiceover", args: { voice: "Ash — dry, warm", words: 52 }, result: "0:19 audio", ms: 1900, node: a.id },
  ]);
  a.step("Adding captions & cutting crops", 1);
  await r.tools([{ via: "captions", fn: "burn_captions", title: "Adding captions", args: { style: "bold", safe_zone: "tiktok" }, result: "38 words timed", ms: 1200, node: a.id }]);
  a.done("0:20 · 9:16, 4:5 and 1:1 cuts");
  r.focus(a.id);
  await r.say("First cut is ready, with a version shaped for each platform. Tap it to watch full screen.");
  r.push({ kind: "video", id: newId("vd") });
  return a.id;
};

export const ACTIONS: Record<ActionKind | "connect", Action> = {
  async connect(r) {
    await r.think(["They want to link accounts. I only need read‑insights and publish scopes.", "TikTok has the most headroom in this niche — suggest it first."], 650);
    await r.say("Link whichever accounts you want me to post to. I only ask to read insights and publish — never DMs or passwords. You can disconnect any time from the top right.");
    r.push({ kind: "connect", id: newId("cn") });
    return "Showed the connect card.";
  },

  async scout(r) {
    const proj = r.getProject();
    r.status("Reading the niche…");
    const a = r.action("scout", "Scan the niche", "Finding accounts your audience follows");
    await r.think([
      `${proj.name} sells focus. The niche is study‑with‑me, deep work and anti‑procrastination content.`,
      "Find accounts the same audience already follows, then read their top posts from the last 30 days.",
      "Rank by views relative to follower count, so big accounts don't drown out what's actually working.",
    ]);
    const runsId = newId("rn");
    const t0 = Date.now();
    const runs: AgentRun[] = [
      { id: "r1", name: "Map the niche", status: "running", step: "Searching #deepwork #studytok", startedAt: t0 },
      { id: "r2", name: "Pull top posts", status: "queued", step: "Waiting for accounts" },
      { id: "r3", name: "Break down hooks", status: "queued", step: "Waiting for posts" },
    ];
    r.push({ kind: "runs", id: runsId, runs });
    const setRun = (rid: string, p: Partial<AgentRun>) => r.patch(runsId, (m) => (m.kind === "runs" ? { ...m, runs: m.runs.map((x) => (x.id === rid ? { ...x, ...p } : x)) } : m));
    await r.sleep(1300);
    setRun("r1", { status: "done", step: "3 accounts · 1.5M combined followers", endedAt: Date.now() });
    setRun("r2", { status: "running", step: "Reading posts", startedAt: Date.now() });
    a.step("Reading 137 posts from 3 accounts");
    await r.tools(
      COMPETITORS.map((c, i) => ({
        via: c.platform,
        fn: "scrape_profile",
        title: `Reading ${c.handle}`,
        args: { handle: c.handle, window: "30d", sort: "views/followers" },
        result: `${[42, 37, 58][i]} posts · top ${["1.9M", "880k", "3.4M"][i]} views`,
        ms: 1200 + i * 450,
        node: a.id,
      })),
    );
    setRun("r2", { status: "done", step: "137 posts read", endedAt: Date.now() });
    setRun("r3", { status: "running", step: "Grouping hook patterns", startedAt: Date.now() });
    a.step("Grouping hook patterns");
    await r.sleep(1300);
    setRun("r3", { status: "done", step: "6 patterns · 4 fit your voice", endedAt: Date.now() });
    a.done("6 patterns · confession hooks win 3.1×");
    r.focus(a.id);
    await r.say("Here's what's working in your niche right now. Confession hooks with real numbers beat everything else — about **3.1× the views** of polished product demos. Tap any post to watch it.");
    r.push({ kind: "niche", id: newId("ni") });
    return "Sample niche board shown.";
  },

  async plan(r) {
    r.status("Planning the week…");
    const a = r.action("plan", "Plan next week", "Checking when your followers are online");
    await r.think([
      "Lean on the patterns that scored highest: confession hooks, POVs and frameworks.",
      "TikTok gets 3 posts, Instagram 3, Facebook 1. The audience peaks 8–9am and 6–7pm.",
      "Leave Sunday empty — that's the hand‑written weekly recap.",
    ]);
    await r.tools([
      { via: "analytics", fn: "best_times", title: "Checking when your followers are online", args: { platforms: "ig, tt, fb", lookback: "90d" }, result: "Peaks 8:30 & 18:00", ms: 1300, node: a.id },
      { via: "core", fn: "draft_calendar", title: "Drafting next week", args: { posts: 7, mix: "4 video · 2 carousel · 1 story" }, result: "7 posts across 6 days", ms: 1800, node: a.id, onDone: () => a.step("Drafting 7 posts") },
    ]);
    a.done("7 posts · 3 platforms · Mon–Sat");
    r.focus(a.id);
    await r.say("Next week's plan. Drag posts between days — I'll re‑check timings when you do.");
    r.push({ kind: "plan", id: newId("pl") });
    return "Sample plan shown.";
  },

  /** Offline mode: make, then offer to post (the agent calls the two as separate tools). */
  async create(r) {
    const made = await makeVideo(r);
    await r.sleep(700);
    const outcome = await publishFlow(r, made);
    return `Demo: made a 20-second vertical video. ${outcome}`;
  },

  async publish(r) {
    const made = r.getChat()?.nodes.findLast((n) => n.action === "create" && n.status === "done");
    if (!made) {
      await r.say("There's nothing in this chat to post yet — I'll make the video first.");
      return ACTIONS.create(r, "");
    }
    return publishFlow(r, made.id);
  },

  async critique(r) {
    r.status("Watching your video…");
    const a = r.action("critique", "Review your video", "Watching frame by frame");
    await r.think([
      "34‑second launch teaser. The first 3 seconds decide everything — check them frame by frame.",
      "Compare pacing and caption placement with the top 20 posts in the niche.",
      "Score hook, pacing, captions, audio and CTA; pin each fix to a timestamp.",
    ]);
    await r.tools([
      { via: "core", fn: "extract_frames", title: "Watching your video", args: { file: "launch-teaser-v3.mp4", fps: 4 }, result: "136 frames", ms: 1500, node: a.id },
      { via: "captions", fn: "transcribe", title: "Transcribing audio", args: { lang: "en" }, result: "71 words", ms: 1200, node: a.id },
      { via: "scraper", fn: "benchmark", title: "Comparing with the niche's top 20", args: { niche: "deep work", n: 20 }, result: "Hook 1.4s slower than median", ms: 1800, node: a.id, onDone: () => a.step("Benchmarking against top 20") },
    ]);
    a.done("72/100 · fix the first 2 seconds");
    r.focus(a.id);
    await r.say("Solid bones — pacing and audio are good. The first 2 seconds are losing most viewers. Fix the hook and this could do 2–3× better.");
    r.push({ kind: "critique", id: newId("cr") });
    return "Demo critique: 72/100. Hook is weakest (logo first, 1.4s slower than the niche median); CTA arrives too late; pacing and audio are good.";
  },

  async captions(r, text) {
    r.status("Writing…");
    const a = r.action("captions", "Write hooks & captions", "Drafting in your voice");
    await r.think(["Hooks that scored best here: confession, POV, myth‑bust.", "Keep it calm and a little dry — no hype words.", /hashtag/i.test(text) ? "Mix 2 broad tags with 3 niche ones." : "Under 9 words each so they fit on screen."], 700);
    await r.tools([{ via: "core", fn: "draft_content", title: "Drafting hooks", args: { n: 5, voice: "calm, witty" }, result: "5 hooks · 3 captions", ms: 1300, node: a.id }]);
    a.done("5 hooks ready to use");
    await r.say("Five hooks in your voice — each is built on a pattern that's working right now:");
    r.push({
      kind: "list",
      id: newId("ls"),
      title: "Hooks",
      items: ["I worked 8 hours. Real focus: 47 minutes.", "POV: your timer saw you open Instagram again.", "25 minutes is the wrong number. Here's why.", "I stopped making to‑do lists. I make 3 blocks.", "Rate my focus score from yesterday (be honest)."],
    });
    return "Sample hooks shown.";
  },

  async report(r) {
    r.status("Checking performance…");
    const a = r.action("report", "Check performance", "Pulling the last 7 days");
    await r.think(["Pull reach, watch time and saves for the last 7 days on every linked account.", "Compare with the 30‑day average so a single viral post doesn't skew it."], 700);
    await r.tools(
      (r.getProject().connected.length ? r.getProject().connected : PLATFORMS).map((p, i) => ({ via: p, fn: "get_performance", title: `Reading ${PLATFORM_META[p].name} insights`, args: { window: "7d" }, result: ["+38% reach", "+12% reach", "flat"][i] ?? "ok", ms: 1000 + i * 350, node: a.id })),
    );
    a.done("Reach +38% vs 30‑day average");
    await r.say("Offline mode, sample numbers: you're ahead of your average this week, mostly from the TikTok confession post. Facebook is flat — I'd move one of its slots to Instagram.");
    r.push({ kind: "posted", id: newId("po") });
    return "Demo insights: reach +38% vs the 30-day average, mostly from TikTok; Facebook flat.";
  },

  async read(r) {
    const a = r.action("read", "Read the site", `Reading ${r.getProject().url}`);
    await r.sleep(900);
    a.done("Brand profile ready");
    return "Read the site.";
  },

  /** Watching and reminders need the server; the demo just answers. */
  later(r, text) {
    return ACTIONS.answer(r, text);
  },

  /** The demo has no separate brief step: briefs lead straight into drafting. */
  brief(r, text) {
    return ACTIONS.captions(r, text);
  },

  async memory(r, text) {
    const a = r.action("memory", "Remember", "Saving what you told me");
    await r.tools([{ via: "core", fn: "remember", title: "Remembering 1 thing", args: { kind: "preference" }, result: "Saved 1", ms: 600, node: a.id }]);
    a.done("Saved 1 · from you");
    await r.say("Noted. I'll use that in every chat from now on. You can see and edit it in **Memory**.");
    return `Remembered: ${text}`;
  },

  async answer(r, text) {
    r.status("Thinking…");
    const short = text.length > 38 ? `${text.slice(0, 36).trim()}…` : text;
    const a = r.action("answer", short.charAt(0).toUpperCase() + short.slice(1), "Thinking it through");
    await r.think([`They asked: “${short}”.`, `Ground the answer in what I know about ${r.getProject().name}, its audience and what's working in the niche.`, "Give a direct answer, then offer one concrete next step I can take."], 750);
    await r.tools([{ via: "core", fn: "search_memory", title: "Checking brand notes and past results", args: { query: short }, result: "4 relevant notes", ms: 1100, node: a.id }]);
    a.done("Answered · 1 next step");
    await r.say(
      `Here's my take. For ${r.getProject().name}, the thing that moves the needle is posting one honest, specific video a day where people already are — short hooks with real numbers. I can turn this into something concrete: want me to **draft a plan**, **make a video**, or **research what's working** first?`,
    );
    return "Answered.";
  },
};

/** The real agent's browser tools, served by the scripted demo. */
export const BROWSER_TOOL_HANDLERS: Record<BrowserToolName, (r: Runner, input: unknown) => Promise<unknown>> = {
  async request_connection(r, input) {
    const reason = (input as { reason?: string })?.reason;
    r.push({ kind: "connect", id: newId("cn"), reason });
    return { connected: r.getProject().connected };
  },
};

/* ------------------------------------------------------------------ */
/* Offline mode: pick actions from the text, in the order asked.      */
/* ------------------------------------------------------------------ */

const INTENTS: { a: ActionKind | "connect"; re: RegExp }[] = [
  { a: "connect", re: /\b(connect|link|hook up|add) (my )?(accounts?|instagram|tiktok|facebook|socials?)/i },
  { a: "memory", re: /\b(remember|note that|keep in mind|from now on|going forward)\b/i },
  { a: "scout", re: /compet|niche|trend|what'?s working|research|inspir|viral|spy|scout/i },
  { a: "plan", re: /\bplan|calendar|schedule|week|strategy|cadence/i },
  { a: "create", re: /\b(make|create|generate|render|produce|shoot|edit)\b.*\b(video|reel|tiktok|clip|short|post|content)|\bvideo idea/i },
  { a: "publish", re: /\b(post|publish|ship|go live|upload)\b/i },
  { a: "critique", re: /review|critique|feedback|roast|rate my|what do you think of (my|this)/i },
  { a: "captions", re: /caption|\bhooks?\b|hashtag|\bcopy\b|headline|\bscript\b|\bwrite\b/i },
  { a: "report", re: /how (did|is|are)|performance|analytics|stats|metrics|results|insight|report|growing/i },
];

export function routeIntent(text: string): (ActionKind | "connect")[] {
  const hits = INTENTS.map(({ a, re }) => ({ a, i: text.search(re) })).filter((x) => x.i >= 0);
  hits.sort((x, y) => x.i - y.i);
  let out = [...new Set(hits.map((h) => h.a))];
  // "make a video and post it": making already ends in a publish approval
  if (out.includes("create")) out = out.filter((a) => a !== "publish");
  // "write a script for a video" is copywriting, not rendering
  if (out.includes("captions") && out.includes("create") && /script|caption|hook/i.test(text) && !/render|generate|make/i.test(text)) out = out.filter((a) => a !== "create");
  return out.length ? out : ["answer"];
}
