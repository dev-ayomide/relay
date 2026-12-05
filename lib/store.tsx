"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import type { ActionKind, CanvasNode, Chat, Msg, Project, ToolCall } from "./types";
import { PLATFORM_META, PLATFORMS, type Platform } from "@/components/icons/brands";
import { COMPETITORS } from "./mock-data";
import type { AgentRun } from "@/components/vendor/aicss/agent-runs/AgentRuns";

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

let uid = 0;
export const newId = (p: string) => `${p}-${Date.now().toString(36)}${(++uid).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

const BASE_NODES: CanvasNode[] = [
  { id: "agent", kind: "agent" },
  { id: "site", kind: "site" },
];

export function blankChat(title = "New chat"): Chat {
  return { id: newId("chat"), title, createdAt: Date.now(), messages: [], nodes: BASE_NODES, focus: null, busy: false };
}

export function blankProject(p: { name: string; url: string; tagline?: string; color?: string; connected?: Platform[] }): Project {
  const chat = blankChat();
  return {
    id: newId("proj"),
    name: p.name,
    url: p.url,
    tagline: p.tagline ?? "Your product, in front of the right people.",
    color: p.color ?? "#5B5BF6",
    connected: p.connected ?? [],
    chats: [chat],
    activeChat: chat.id,
  };
}

type State = { projects: Project[]; activeProject: string; hydrated: boolean };

/** Seed data is fully deterministic — it's prerendered on the server. */
function seedProject(id: string, p: Omit<Project, "id" | "chats" | "activeChat">): Project {
  const chat: Chat = { id: `${id}-chat-1`, title: "New chat", createdAt: 0, messages: [], nodes: BASE_NODES, focus: null, busy: false };
  return { ...p, id, chats: [chat], activeChat: chat.id };
}

function initial(): State {
  const tempo = seedProject("tempo", { name: "Tempo", url: "tempo.so", tagline: "The focus timer that plans your deep work for you.", color: "#FF6B3D", connected: [] });
  const drift = seedProject("driftwood", { name: "Driftwood", url: "driftwood.coffee", tagline: "Small‑batch coffee, delivered on your schedule.", color: "#8A5A3B", connected: ["instagram"] });
  return { projects: [tempo, drift], activeProject: tempo.id, hydrated: false };
}

type Action =
  | { t: "set"; fn: (s: State) => State }
  | { t: "project"; pid: string; fn: (p: Project) => Project }
  | { t: "chat"; pid: string; cid: string; fn: (c: Chat) => Chat };

function reducer(s: State, a: Action): State {
  switch (a.t) {
    case "set":
      return a.fn(s);
    case "project":
      return { ...s, projects: s.projects.map((p) => (p.id === a.pid ? a.fn(p) : p)) };
    case "chat":
      return { ...s, projects: s.projects.map((p) => (p.id === a.pid ? { ...p, chats: p.chats.map((c) => (c.id === a.cid ? a.fn(c) : c)) } : p)) };
  }
}

/* ------------------------------------------------------------------ */
/* Intent → actions. The agent is freeform: one message can trigger    */
/* several actions, in the order the user asked for them.              */
/* ------------------------------------------------------------------ */

const INTENTS: { a: ActionKind | "connect"; re: RegExp }[] = [
  { a: "connect", re: /\b(connect|link|hook up|add) (my )?(accounts?|instagram|tiktok|facebook|socials?)/i },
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
  // "make a video and post it" — making already ends in a publish approval
  if (out.includes("create")) out = out.filter((a) => a !== "publish");
  // "write a script for a video" is copywriting, not rendering
  if (out.includes("captions") && out.includes("create") && /script|caption|hook/i.test(text) && !/render|generate|make/i.test(text)) out = out.filter((a) => a !== "create");
  return out.length ? out : ["answer"];
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

class Cancelled extends Error {}

type Ctx = {
  state: State;
  project: Project;
  chat: Chat;
  /** Ask the agent anything, in the open chat. */
  send: (text: string, attachment?: { name: string; size: string; duration: string }) => void;
  stop: () => void;
  connect: (p: Platform) => Promise<void>;
  disconnect: (p: Platform) => void;
  approve: (msgId: string, answer: string) => void;
  focus: (nodeId: string) => void;
  newChat: () => void;
  openChat: (cid: string) => void;
  deleteChat: (cid: string) => void;
  newProject: (p: { name: string; url: string; tagline?: string; color?: string }) => void;
  openProject: (pid: string) => void;
  autoplay: () => void;
  resetAll: () => void;
};

const StoreCtx = createContext<Ctx | null>(null);
const SAVE_KEY = "relay.workspace.v2";

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, initial);
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  });

  /* ---- persistence: load once, then save (minus anything mid-flight) ---- */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Omit<State, "hydrated">;
        const settle = (c: Chat): Chat => ({
          ...c,
          busy: false,
          status: undefined,
          nodes: c.nodes.map((n) => (n.status === "running" || n.status === "waiting" ? { ...n, status: "done" } : n)),
          messages: c.messages.map((m) => (m.kind === "thinking" && !m.done ? { ...m, done: true, endedAt: m.startedAt + 3000 } : m.kind === "approval" && !m.answered ? { ...m, answered: "Not yet" } : m)),
        });
        dispatch({ t: "set", fn: () => ({ ...saved, projects: saved.projects.map((p) => ({ ...p, chats: p.chats.map(settle) })), hydrated: true }) });
        return;
      }
    } catch {}
    dispatch({ t: "set", fn: (s) => ({ ...s, hydrated: true }) });
  }, []);
  useEffect(() => {
    if (!state.hydrated) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify({ projects: state.projects, activeProject: state.activeProject }));
      } catch {}
    }, 400);
    return () => clearTimeout(t);
  }, [state]);

  /** One generation counter per chat, so stopping one chat leaves the others running. */
  const gens = useRef<Record<string, number>>({});
  const approvals = useRef<Record<string, (a: string) => void>>({});
  const autoGen = useRef(0);

  const api = useMemo(() => {
    const getProject = (pid: string) => stateRef.current.projects.find((p) => p.id === pid)!;
    const getChat = (pid: string, cid: string) => getProject(pid)?.chats.find((c) => c.id === cid);

    /** Everything a running action needs, bound to one chat. */
    const runner = (pid: string, cid: string) => {
      const g = (gens.current[cid] ??= 0);
      const alive = () => gens.current[cid] === g;
      const guard = () => {
        if (!alive()) throw new Cancelled();
      };
      const sleep = (ms: number) => new Promise<void>((res, rej) => setTimeout(() => (alive() ? res() : rej(new Cancelled())), ms));
      const upd = (fn: (c: Chat) => Chat) => dispatch({ t: "chat", pid, cid, fn });
      const push = (msg: Msg) => upd((c) => ({ ...c, messages: [...c.messages, msg] }));
      const patch = (mid: string, fn: (m: Msg) => Msg) => upd((c) => ({ ...c, messages: c.messages.map((m) => (m.id === mid ? fn(m) : m)) }));
      const status = (s?: string) => upd((c) => ({ ...c, status: s }));
      const focus = (id: string) => upd((c) => ({ ...c, focus: { id, n: (c.focus?.n ?? 0) + 1 } }));
      const addNode = (n: CanvasNode) => upd((c) => (c.nodes.some((x) => x.id === n.id) ? c : { ...c, nodes: [...c.nodes, n] }));
      const setNode = (id: string, p: Partial<CanvasNode>) => upd((c) => ({ ...c, nodes: c.nodes.map((n) => (n.id === id ? { ...n, ...p } : n)) }));

      /**
       * Each request becomes its own row off the agent; the actions inside one request chain
       * left‑to‑right. So the canvas reads as a list of stories, never a tangle.
       */
      let last: string | null = null;

      const action = (kind: ActionKind, title: string, detail: string, parent?: string) => {
        const nid = newId(kind);
        addNode({ id: nid, kind: "action", parent: parent ?? last ?? "agent", action: kind, title, status: "running", detail });
        last = nid;
        focus(nid);
        return {
          id: nid,
          step: (d: string, progress?: number) => setNode(nid, { detail: d, progress }),
          done: (d: string) => setNode(nid, { status: "done", detail: d, progress: undefined }),
          wait: (d: string) => setNode(nid, { status: "waiting", detail: d }),
        };
      };

      const say = async (text: string) => {
        push({ kind: "text", id: newId("t"), text });
        await sleep(300 + text.length * 5);
      };

      const think = async (steps: string[], per = 850) => {
        const mid = newId("th");
        push({ kind: "thinking", id: mid, steps: [steps[0]], done: false, startedAt: Date.now() });
        for (let i = 1; i < steps.length; i++) {
          await sleep(per);
          patch(mid, (m) => (m.kind === "thinking" ? { ...m, steps: steps.slice(0, i + 1) } : m));
        }
        await sleep(per);
        patch(mid, (m) => (m.kind === "thinking" ? { ...m, done: true, endedAt: Date.now() } : m));
        await sleep(250);
      };

      type Call = Omit<ToolCall, "id" | "status" | "startedAt"> & { ms: number; progressive?: boolean; onDone?: () => void; onTick?: (p: number) => void };
      const tools = async (calls: Call[]) => {
        const mid = newId("tc");
        const now = Date.now();
        const full = calls.map((c) => ({ ...c, id: newId("c") }));
        push({ kind: "tools", id: mid, calls: full.map((c) => ({ id: c.id, via: c.via, fn: c.fn, title: c.title, args: c.args, result: c.result, status: "running", startedAt: now, node: c.node })) });
        const setCall = (id: string, p: Partial<ToolCall>) => patch(mid, (m) => (m.kind === "tools" ? { ...m, calls: m.calls.map((x) => (x.id === id ? { ...x, ...p } : x)) } : m));
        await Promise.all(
          full.map(async (c) => {
            if (c.progressive) {
              const ticks = 20;
              for (let i = 1; i <= ticks; i++) {
                await sleep(c.ms / ticks);
                setCall(c.id, { progress: i / ticks });
                c.onTick?.(i / ticks);
              }
            } else await sleep(c.ms);
            c.onDone?.();
            setCall(c.id, { status: "done", endedAt: Date.now() });
          }),
        );
        await sleep(200);
      };

      const waitApproval = (mid: string) =>
        new Promise<string>((res, rej) => {
          approvals.current[mid] = (a) => (alive() ? res(a) : rej(new Cancelled()));
        });

      const waitFor = async (ok: () => boolean) => {
        while (!ok()) await sleep(300);
      };

      return { pid, cid, alive, guard, sleep, push, patch, status, focus, addNode, setNode, action, say, think, tools, waitApproval, waitFor, getProject: () => getProject(pid), getChat: () => getChat(pid, cid) };
    };

    type R = ReturnType<typeof runner>;

    /* ---------------- actions the agent can take ---------------- */

    const ensureAccounts = async (r: R, why: string) => {
      if (r.getProject().connected.length) return;
      r.status("Waiting for an account…");
      await r.say(why);
      r.push({ kind: "connect", id: newId("cn"), reason: "posting" });
      await r.waitFor(() => r.getProject().connected.length > 0);
      await r.sleep(900);
      await r.say(`Thanks — ${r.getProject().connected.map((p) => PLATFORM_META[p].name).join(" and ")} linked. Carrying on.`);
    };

    const ACTIONS: Record<ActionKind | "connect", (r: R, text: string) => Promise<void>> = {
      async connect(r) {
        await r.think(["They want to link accounts. I only need read‑insights and publish scopes.", "TikTok has the most headroom in this niche — suggest it first."], 650);
        await r.say("Link whichever accounts you want me to post to. I only ask to read insights and publish — never DMs or passwords. You can disconnect any time from the top right.");
        r.push({ kind: "connect", id: newId("cn") });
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
      },

      async create(r) {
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
        await r.sleep(700);
        await publishFlow(r, a.id);
      },

      async publish(r) {
        const made = r.getChat()?.nodes.find((n) => n.action === "create" && n.status === "done");
        if (!made) {
          await r.say("There's nothing in this chat to post yet — I'll make the video first.");
          return ACTIONS.create(r, "");
        }
        await publishFlow(r, made.id);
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
      },

      async captions(r, text) {
        r.status("Writing…");
        const a = r.action("captions", "Write hooks & captions", "Drafting in your voice");
        await r.think(["Hooks that scored best here: confession, POV, myth‑bust.", "Keep it calm and a little dry — no hype words.", /hashtag/i.test(text) ? "Mix 2 broad tags with 3 niche ones." : "Under 9 words each so they fit on screen."], 700);
        await r.tools([{ via: "core", fn: "write_copy", title: "Drafting hooks", args: { n: 5, voice: "calm, witty" }, result: "5 hooks · 3 captions", ms: 1300, node: a.id }]);
        a.done("5 hooks ready to use");
        await r.say("Five hooks in your voice — each is built on a pattern that's working right now:");
        r.push({
          kind: "list",
          id: newId("ls"),
          title: "Hooks",
          items: [
            "I worked 8 hours. Real focus: 47 minutes.",
            "POV: your timer saw you open Instagram again.",
            "25 minutes is the wrong number. Here's why.",
            "I stopped making to‑do lists. I make 3 blocks.",
            "Rate my focus score from yesterday (be honest).",
          ],
        });
      },

      async report(r) {
        r.status("Checking performance…");
        const a = r.action("report", "Check performance", "Pulling the last 7 days");
        await r.think(["Pull reach, watch time and saves for the last 7 days on every linked account.", "Compare with the 30‑day average so a single viral post doesn't skew it."], 700);
        await r.tools(
          (r.getProject().connected.length ? r.getProject().connected : PLATFORMS).map((p, i) => ({ via: p, fn: "get_insights", title: `Reading ${PLATFORM_META[p].name} insights`, args: { window: "7d" }, result: ["+38% reach", "+12% reach", "flat"][i] ?? "ok", ms: 1000 + i * 350, node: a.id })),
        );
        a.done("Reach +38% vs 30‑day average");
        await r.say("You're ahead of your average this week, mostly from the TikTok confession post. Facebook is flat — I'd move one of its slots to Instagram.");
        r.push({ kind: "posted", id: newId("po") });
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
      },
    };

    const publishFlow = async (r: R, videoNode: string) => {
      const aid = newId("ap");
      r.push({ kind: "approval", id: aid });
      r.status("Waiting for your go‑ahead");
      r.setNode(videoNode, { status: "waiting", detail: "Waiting for your go‑ahead" });
      const answer = await r.waitApproval(aid);
      r.guard();
      r.setNode(videoNode, { status: "done", detail: "0:20 · 9:16, 4:5 and 1:1 cuts" });
      if (answer === "Not yet") {
        await r.say("No problem — it's saved in this chat. Say **post it** whenever you're ready.");
        return;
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
      pub.done(now ? `Live on ${targets.length} platform${targets.length > 1 ? "s" : ""}` : `Queued on ${targets.length}`);
      r.focus(pub.id);
      if (now) r.push({ kind: "posted", id: newId("po") });
      else await r.say("Scheduled for Monday 8:30 — your audience's best window. I'll tell you how it does.");
    };

    /* ---------------- public API ---------------- */

    const active = () => {
      const s = stateRef.current;
      const p = s.projects.find((x) => x.id === s.activeProject) ?? s.projects[0];
      return { pid: p.id, cid: p.activeChat };
    };

    const execute = (pid: string, cid: string, text: string, attachment?: { name: string; size: string; duration: string }) => {
      const chat = getChat(pid, cid);
      if (!chat || chat.busy) return;
      const r = runner(pid, cid);
      const plan = attachment ? (["critique"] as const) : routeIntent(text);
      r.push({ kind: "user", id: newId("u"), text, attachment });
      dispatch({
        t: "chat",
        pid,
        cid,
        fn: (c) => ({ ...c, busy: true, title: c.messages.length <= 1 && c.title === "New chat" ? titleFrom(text) : c.title }),
      });
      (async () => {
        for (const a of plan) {
          await ACTIONS[a](r, text);
          r.guard();
        }
      })()
        .catch((e) => {
          if (!(e instanceof Cancelled)) console.error(e);
        })
        .finally(() => {
          if (r.alive()) dispatch({ t: "chat", pid, cid, fn: (c) => ({ ...c, busy: false, status: undefined }) });
        });
    };

    const send: Ctx["send"] = (text, attachment) => {
      const { pid, cid } = active();
      execute(pid, cid, text, attachment);
    };

    const stop = () => {
      const { pid, cid } = active();
      gens.current[cid] = (gens.current[cid] ?? 0) + 1;
      autoGen.current++;
      dispatch({
        t: "chat",
        pid,
        cid,
        fn: (c) => ({ ...c, busy: false, status: undefined, nodes: c.nodes.map((n) => (n.status === "running" || n.status === "waiting" ? { ...n, status: "done", detail: "Stopped" } : n)) }),
      });
    };

    const connect = async (p: Platform) => {
      const { pid } = active();
      dispatch({ t: "project", pid, fn: (x) => (x.connected.includes(p) ? x : { ...x, connected: [...x.connected, p] }) });
    };
    const disconnect = (p: Platform) => {
      const { pid } = active();
      dispatch({ t: "project", pid, fn: (x) => ({ ...x, connected: x.connected.filter((q) => q !== p) }) });
    };

    const approve = (mid: string, answer: string) => {
      const { pid, cid } = active();
      dispatch({ t: "chat", pid, cid, fn: (c) => ({ ...c, messages: c.messages.map((m) => (m.id === mid && m.kind === "approval" ? { ...m, answered: answer } : m)) }) });
      approvals.current[mid]?.(answer);
    };

    const focus = (nid: string) => {
      const { pid, cid } = active();
      dispatch({ t: "chat", pid, cid, fn: (c) => ({ ...c, focus: { id: nid, n: (c.focus?.n ?? 0) + 1 } }) });
    };

    const newChat = () => {
      const { pid } = active();
      const p = getProject(pid);
      const current = p.chats.find((c) => c.id === p.activeChat);
      // reuse an untouched chat instead of piling up empties
      if (current && current.messages.length === 0) return;
      const c = blankChat();
      dispatch({ t: "project", pid, fn: (x) => ({ ...x, chats: [c, ...x.chats], activeChat: c.id }) });
    };
    const openChat = (cid: string) => {
      const { pid } = active();
      dispatch({ t: "project", pid, fn: (x) => ({ ...x, activeChat: cid }) });
    };
    const deleteChat = (cid: string) => {
      const { pid } = active();
      gens.current[cid] = (gens.current[cid] ?? 0) + 1;
      dispatch({
        t: "project",
        pid,
        fn: (x) => {
          const chats = x.chats.filter((c) => c.id !== cid);
          const list = chats.length ? chats : [blankChat()];
          return { ...x, chats: list, activeChat: x.activeChat === cid ? list[0].id : x.activeChat };
        },
      });
    };

    const newProject: Ctx["newProject"] = (p) => {
      const proj = blankProject(p);
      dispatch({ t: "set", fn: (s) => ({ ...s, projects: [...s.projects, proj], activeProject: proj.id }) });
    };
    const openProject = (pid: string) => dispatch({ t: "set", fn: (s) => ({ ...s, activeProject: pid }) });

    const resetAll = () => {
      Object.keys(gens.current).forEach((k) => (gens.current[k] += 1));
      autoGen.current++;
      try {
        localStorage.removeItem(SAVE_KEY);
      } catch {}
      dispatch({ t: "set", fn: () => ({ ...initial(), hydrated: true }) });
    };

    /** A guided tour in a fresh chat: link accounts, research, make, and stop at the approval. */
    const autoplay = async () => {
      const ag = ++autoGen.current;
      const ok = () => ag === autoGen.current;
      const pause = (ms: number) => new Promise<void>((res, rej) => setTimeout(() => (ok() ? res() : rej(new Cancelled())), ms));
      const idle = async () => {
        await pause(250);
        while (getChat(active().pid, active().cid)?.busy) await pause(200);
      };
      try {
        newChat();
        await pause(500);
        const { pid } = active();
        for (const p of PLATFORMS) {
          if (getProject(pid).connected.includes(p)) continue;
          await pause(650);
          await connect(p);
        }
        await pause(900);
        send("What's working for accounts like mine right now?");
        await idle();
        await pause(1200);
        send("Nice — make a video from the top idea and post it");
      } catch {}
    };

    return { send, stop, connect, disconnect, approve, focus, newChat, openChat, deleteChat, newProject, openProject, autoplay, resetAll };
  }, []);

  const value = useMemo<Ctx>(() => {
    const project = state.projects.find((p) => p.id === state.activeProject) ?? state.projects[0];
    const chat = project.chats.find((c) => c.id === project.activeChat) ?? project.chats[0];
    return { state, project, chat, ...api };
  }, [state, api]);
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

function titleFrom(text: string) {
  const t = text.replace(/\s+/g, " ").trim();
  const s = t.length > 34 ? `${t.slice(0, 32).trim()}…` : t;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function useStore() {
  const c = useContext(StoreCtx);
  if (!c) throw new Error("useStore outside StoreProvider");
  return c;
}

/** Follow-ups that make sense after what this chat has done so far. */
export function suggestionsFor(chat: Chat): string[] {
  const did = new Set(chat.nodes.filter((n) => n.kind === "action").map((n) => n.action));
  if (!did.size) return ["What's working in my niche right now?", "Plan my content for next week", "Make a video about our best feature", "Write 5 hooks for TikTok"];
  const out: string[] = [];
  if (did.has("scout") && !did.has("create")) out.push("Make a video from the top idea");
  if (did.has("scout") && !did.has("plan")) out.push("Plan a week around these patterns");
  if (did.has("plan") && !did.has("create")) out.push("Make Monday's video");
  if (did.has("create") && !did.has("publish")) out.push("Post it");
  if (did.has("publish") || did.has("create")) out.push("How are my posts doing?");
  if (!did.has("captions")) out.push("Write captions for these");
  if (!did.has("scout")) out.push("What are competitors posting?");
  return out.slice(0, 4);
}

/** The handle a project's account shows. Tempo uses the mock data; others derive one from the name. */
export function handleFor(project: Pick<Project, "id" | "name">, p: Platform) {
  if (project.id === "tempo") return PLATFORM_META[p].handle;
  const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return p === "facebook" ? project.name : p === "instagram" ? `@${slug}.co` : `@${slug}`;
}
