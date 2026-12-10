import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { generateText, Output } from "ai";
import { z } from "zod";
import type { Brief, CheckedDraft, MediaSet, NichePost } from "@relay/shared/schemas";
import type { ResearchOutput } from "@relay/shared/ui";
import { CALL, modelFor } from "@/ai/models";
import { closeDb } from "@/db/client";
import { brandBrief } from "@/modules/agent/instructions";
import { toContext } from "@/modules/agent/service";
import { ask as askModel } from "@/modules/agent/tools/content";
import { draftContent, writeBrief } from "@/modules/content/service";

/**
 * Phase 3's "done when" checks (PLAN.md), against the real models:
 *   npm run check:phase3 -w @relay/api -- [research] [carousel] [prefer] [--base URL] [--count N]
 * research and carousel go through a running API over plain HTTP (no browser anywhere); prefer
 * calls the content services directly. Nothing is ever posted.
 *
 * prefer: the same 20 saved briefs (apps/api/evals/phase3-briefs.json, written on the first run) go
 * through the new path (draft_content) and the old one (write_copy's prompt, kept below). A model
 * reading as the brief's audience picks blind, in random order; docs/evals/phase3-preference.html
 * lets people do the same, which is the real test.
 */

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const wanted = args.filter((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
const parts = wanted.length ? wanted : ["research", "carousel", "prefer"];
const base = flag("base") ?? "http://localhost:4000";
const COUNT = Number(flag("count") ?? 20);
const ORIGIN = "http://localhost:3000";
const ROOT = resolve(import.meta.dirname, "../../../..");
const BRIEFS = resolve(ROOT, "apps/api/evals/phase3-briefs.json");
const REPORT = resolve(ROOT, "docs/evals/phase3-preference.html");
const out = (s: string) => process.stdout.write(`${s}\n`);

type Case = { name: string; pass: boolean; detail: string };
const results: Case[] = [];
const check = (name: string, pass: boolean, detail: string) => {
  results.push({ name, pass, detail });
  out(`${pass ? "PASS" : "FAIL"}  ${name}\n      ${detail.replace(/\n/g, " ").slice(0, 400)}`);
};

/* ---------------- through the API ---------------- */

let cookie = "";
async function call<T>(path: string, init: { method?: string; json?: unknown } = {}): Promise<T> {
  const res = await fetch(`${base}/api${path}`, {
    method: init.method ?? (init.json ? "POST" : "GET"),
    headers: { cookie, origin: ORIGIN, ...(init.json ? { "content-type": "application/json" } : {}) },
    body: init.json ? JSON.stringify(init.json) : undefined,
  });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

async function signIn() {
  if (cookie) return;
  const login = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ username: "judge", password: "relay-local" }) });
  if (!login.ok) throw new Error(`Sign-in failed (${login.status}). Is the API running, and was npm run db:seed -w @relay/api run?`);
  cookie = login.headers.get("set-cookie")!.split(";")[0]!;
}

/** One message in a new chat, read to the end: the tools called and what they returned. */
async function run(text: string) {
  await signIn();
  const [project] = await call<{ id: string }[]>("/projects");
  const { id: threadId } = await call<{ id: string }>(`/projects/${project!.id}/threads`, { method: "POST" });
  const res = await fetch(`${base}/api/agent`, { method: "POST", headers: { cookie, origin: ORIGIN, "content-type": "application/json" }, body: JSON.stringify({ threadId, message: { text } }) });
  if (!res.ok) throw new Error(`agent: ${res.status} ${await res.text()}`);
  const tools: { name: string; input?: unknown; output?: unknown; error?: string }[] = [];
  let reply = "";
  for (const line of (await res.text()).split("\n")) {
    if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
    const c = JSON.parse(line.slice(6)) as { type: string; delta?: string; toolName?: string; toolCallId?: string; input?: unknown; output?: unknown; errorText?: string };
    if (c.type === "text-delta") reply += c.delta ?? "";
    if (c.type === "tool-input-available") tools.push({ name: c.toolName!, input: c.input });
    if (c.type === "tool-output-available") Object.assign(tools.at(-1) ?? {}, { output: c.output });
    if (c.type === "tool-output-error") Object.assign(tools.at(-1) ?? {}, { error: c.errorText });
    if (c.type === "error") throw new Error(`run failed: ${c.errorText}`);
  }
  return { tools, reply: reply.trim() };
}

/** "What's working for focus apps?" returns real posts from at least three platforms, each with a link and date. */
async function research() {
  out("\nResearch: real posts from three platforms\n");
  const { tools } = await run("What's working for focus apps?");
  const r = tools.find((t) => t.name === "research");
  if (!r?.output) return check("research ran", false, r?.error ?? `tools called: ${tools.map((t) => t.name).join(", ") || "none"}`);
  const o = r.output as ResearchOutput;
  const posts = o.posts as NichePost[];
  const byPlatform = new Map<string, NichePost[]>();
  for (const p of posts) byPlatform.set(p.platform, [...(byPlatform.get(p.platform) ?? []), p]);
  const status = o.sources.map((s) => `${s.platform}: ${s.error ? `error (${s.error.slice(0, 80)})` : `${s.found}`}`).join(", ");
  check("posts from at least three platforms", byPlatform.size >= 3, `${[...byPlatform].map(([p, x]) => `${p} ${x.length}`).join(", ")} · sources: ${status}`);
  const missing = posts.filter((p) => !p.url || !p.date || Number.isNaN(Date.parse(p.date)));
  check("every post has a link and a date", posts.length > 0 && !missing.length, missing.length ? `missing on ${missing.map((p) => `${p.platform}/${p.id}`).join(", ")}` : `${posts.length} posts, e.g. ${posts[0]?.url} (${posts[0]?.date?.slice(0, 10)})`);
  // Real: the links answer. A HEAD per platform is enough to catch made-up URLs.
  const sample = [...byPlatform.values()].map((x) => x[0]!).filter((p) => p.url);
  const live = await Promise.all(sample.map(async (p) => ({ p, ok: await fetch(p.url!, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(15_000) }).then((x) => x.status < 400 || x.status === 403 || x.status === 429).catch(() => false) })));
  check("links open (one per platform)", live.every((l) => l.ok), live.map((l) => `${l.p.platform} ${l.ok ? "ok" : "failed"}`).join(", "));
}

/** A carousel goes from brief to finished images without a browser open. */
async function carousel() {
  out("\nCarousel: brief to finished images, no browser\n");
  const { tools } = await run("Make an Instagram carousel about planning tomorrow's focus blocks the night before. Brief it, draft it, then make the slides.");
  const names = tools.map((t) => t.name);
  check("brief → draft → make_media, in order", ["write_brief", "draft_content", "make_media"].every((n, i, a) => names.indexOf(n) >= 0 && (i === 0 || names.indexOf(n) > names.indexOf(a[i - 1]!))), names.join(" → "));
  const made = tools.find((t) => t.name === "make_media");
  const set = made?.output as (MediaSet & { jobId: string }) | undefined;
  if (!set?.slides) return check("slides made", false, made?.error ?? "make_media returned no slides");
  const images = await Promise.all(set.slides.map(async (s) => {
    const r = await fetch(s.url, { signal: AbortSignal.timeout(20_000) });
    const bytes = r.ok ? (await r.arrayBuffer()).byteLength : 0;
    return { ok: r.ok && (r.headers.get("content-type") ?? "").startsWith("image/") && bytes > 10_000, type: r.headers.get("content-type"), bytes };
  }));
  check(`${set.kind} with ${set.slides.length} finished images`, set.kind === "carousel" && set.slides.length >= 3 && images.every((i) => i.ok), images.map((i) => `${i.type} ${(i.bytes / 1024).toFixed(0)} KB`).join(", "));
}

/* ---------------- old path vs new path ---------------- */

const TOPICS: { topic: string; platform: Brief["platform"]; format?: Brief["format"] }[] = [
  { topic: "Planning tomorrow's focus blocks the night before", platform: "instagram", format: "carousel" },
  { topic: "Two-way Google Calendar sync for focus blocks", platform: "tiktok", format: "video" },
  { topic: "The weekly report: focus hours planned vs kept", platform: "instagram", format: "carousel" },
  { topic: "Why a 25-minute timer doesn't fit deep work", platform: "tiktok", format: "video" },
  { topic: "Team focus schedules so nobody books meetings inside them", platform: "facebook", format: "post" },
  { topic: "A desk reset before the first focus block", platform: "instagram", format: "video" },
  { topic: "Studying for exams with planned blocks instead of to-do lists", platform: "tiktok", format: "video" },
  { topic: "What to do when a focus block gets interrupted", platform: "instagram", format: "carousel" },
  { topic: "Remote engineers protecting their mornings", platform: "facebook", format: "post" },
  { topic: "The difference between being busy and focused", platform: "tiktok", format: "video" },
  { topic: "How many focus hours a day is realistic", platform: "instagram", format: "carousel" },
  { topic: "Turning a to-do list into time blocks in two minutes", platform: "tiktok", format: "video" },
  { topic: "Ending the workday with a shutdown routine", platform: "instagram", format: "post" },
  { topic: "Focus blocks for writers on deadline", platform: "facebook", format: "post" },
  { topic: "Notifications that quietly wreck a focus block", platform: "tiktok", format: "video" },
  { topic: "A calm Monday plan for the whole week", platform: "instagram", format: "carousel" },
  { topic: "Designers and the cost of context switching", platform: "instagram", format: "video" },
  { topic: "Why your phone says six hours of focus but it felt like two", platform: "tiktok", format: "video" },
  { topic: "Planning focus around low-energy afternoons", platform: "facebook", format: "carousel" },
  { topic: "Tempo for students: one free planned block a day", platform: "instagram", format: "post" },
];

/** What the old write_copy tool did, kept here as the baseline: one call, no brief, no checks. */
async function oldPath(project: ReturnType<typeof toContext>, t: { topic: string; platform: string }) {
  const one = async (kind: "hooks" | "captions") => {
    const { output } = await generateText({
      ...CALL,
      model: modelFor("subtask"),
      output: Output.object({ schema: z.object({ items: z.array(z.string().max(600)).min(1).max(10) }) }),
      system:
        `You write ${kind} for short-form social video.\n${brandBrief(project)}\n` +
        "Specific beats generic: real numbers, concrete moments, no hype words, no emoji unless the tone calls for it. " +
        (kind === "hooks" ? "Each hook at most 10 words, readable in one second on screen." : ""),
      prompt: `Write 1 ${kind} for ${t.platform}. About: ${t.topic}`,
    });
    return output.items[0] ?? "";
  };
  return { hook: await one("hooks"), caption: await one("captions") };
}

const judgeSchema = z.object({ pick: z.enum(["A", "B"]), why: z.string().describe("One sentence") });

type Pair = { topic: string; platform: string; format: string; audience: string; old: { hook: string; caption: string }; next: { hook: string; caption: string; angle: string }; newIs: "A" | "B"; model?: { pick: "A" | "B"; why: string } };

async function prefer() {
  out(`\nPreference: ${COUNT} saved briefs, old write_copy vs the new path\n`);
  const project = await exampleProject();
  const ask = askModel();

  let briefs: Brief[] = await readFile(BRIEFS, "utf8").then((s) => JSON.parse(s) as Brief[]).catch(() => []);
  if (briefs.length < COUNT) {
    out(`Writing ${COUNT - briefs.length} briefs (saved to ${BRIEFS.replace(`${ROOT}/`, "")})`);
    const more = await pool(TOPICS.slice(briefs.length, COUNT), 4, (t) => writeBrief(ask, project, t));
    briefs = [...briefs, ...more];
    await mkdir(dirname(BRIEFS), { recursive: true });
    await writeFile(BRIEFS, `${JSON.stringify(briefs, null, 2)}\n`);
  }
  briefs = briefs.slice(0, COUNT);

  let done = 0;
  const pairs = await pool(briefs, 4, async (brief): Promise<Pair> => {
    const [old, drafted] = await Promise.all([oldPath(project, brief), draftContent(ask, { brief, project, recent: [] })]);
    const best: CheckedDraft = drafted.angles[drafted.chosen]!;
    // What a viewer gets: the slides, beats or paragraphs, then the caption. The old path only made a caption.
    const body = best.parts.map((x) => x.text).join("\n");
    const next = { hook: best.hook, caption: `${body}\n\n${best.caption}`, angle: best.angle };
    const newIs = Math.random() < 0.5 ? "A" : "B";
    const [a, b] = newIs === "A" ? [next, old] : [old, next];
    const model = await ask({
      schema: judgeSchema,
      reader: true,
      system: `You are this person, scrolling ${brief.platform}: ${brief.audience}. You see two posts about the same thing. Pick the one you'd stop for and act on (watch, save or send). Judge only what's written.`,
      prompt: `Post A\nHook: ${a.hook}\n${a.caption}\n\nPost B\nHook: ${b.hook}\n${b.caption}`,
    }).catch(() => undefined);
    out(`  ${++done}/${briefs.length} ${brief.topic.slice(0, 60)}: model picked ${model ? (model.pick === newIs ? "new" : "old") : "nothing"}`);
    return { topic: brief.topic, platform: brief.platform, format: brief.format, audience: brief.audience, old, next, newIs, model };
  });

  const judged = pairs.filter((p) => p.model);
  const wins = judged.filter((p) => p.model!.pick === p.newIs).length;
  check(`model reader prefers the new path more often than not (${wins}/${judged.length})`, wins > judged.length / 2, `old wins: ${judged.length - wins}. A model's taste stands in for people here; ${REPORT.replace(`${ROOT}/`, "")} is the blind test for people`);
  await mkdir(dirname(REPORT), { recursive: true });
  await writeFile(REPORT, page(pairs));
  out(`  Blind test for people: ${REPORT.replace(`${ROOT}/`, "")}`);
}

/** The judge login's example project, as the agent would see it. */
async function exampleProject() {
  const { db } = await import("@/db/client");
  const { project } = await import("@/db/schema");
  const [p] = await db().select().from(project).limit(1);
  if (!p?.profile) throw new Error("The example project has no brand profile. Run npm run db:seed -w @relay/api.");
  return toContext(p, {});
}

async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const res: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      res[i] = await fn(items[i]!);
    }
  }));
  return res;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A blind A/B page: votes stay in the browser; "Reveal" shows which was new and what the model picked. */
function page(pairs: Pair[]) {
  const cards = pairs
    .map((p, i) => {
      const [a, b] = p.newIs === "A" ? [p.next, p.old] : [p.old, p.next];
      const side = (label: string, x: { hook: string; caption: string }) => `<button class="side" data-i="${i}" data-pick="${label}"><b>${label}</b><p class="hook">${esc(x.hook)}</p><p>${esc(x.caption)}</p></button>`;
      return `<section data-new="${p.newIs}" data-model="${p.model?.pick ?? ""}"><h2>${i + 1}. ${esc(p.topic)} <small>${p.platform} · ${p.format}</small></h2><p class="who">For: ${esc(p.audience)}</p><div class="pair">${side("A", a)}${side("B", b)}</div><p class="reveal">New path: ${p.newIs} (“${esc(p.next.angle)}”). Model reader picked ${p.model?.pick ?? "–"}: ${esc(p.model?.why ?? "")}</p></section>`;
    })
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Relay: old vs new drafts, blind</title>
<style>
body{font:15px/1.45 system-ui,sans-serif;max-width:960px;margin:32px auto;padding:0 16px;color:#111}
h1{font-size:22px}h2{font-size:16px;margin:28px 0 4px}small{color:#777;font-weight:400}.who{color:#555;margin:0 0 8px;font-size:13px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media(max-width:640px){.pair{grid-template-columns:1fr}}
.side{all:unset;display:flex;flex-direction:column;justify-content:flex-start;cursor:pointer;border:1px solid #ddd;border-radius:12px;padding:12px;white-space:pre-wrap}.side:hover{border-color:#999}.side.on{border-color:#111;box-shadow:0 0 0 2px #111}
.side p{margin:6px 0 0;font-size:13.5px}.hook{font-weight:600;font-size:15px!important}
.reveal{display:none;font-size:13px;color:#555}body.shown .reveal{display:block}
#bar{position:sticky;top:0;background:#fff;padding:10px 0;border-bottom:1px solid #eee;display:flex;gap:12px;align-items:center}
button.act{border:1px solid #111;border-radius:999px;padding:6px 14px;background:#111;color:#fff;cursor:pointer}
</style></head><body>
<h1>Which post would you stop for?</h1>
<p>Each pair is the same brief written two ways: Relay's old one-call copy, and the new path (brief, three angles, checks, critic). Sides are shuffled. Pick one per pair, then reveal.</p>
<div id="bar"><span id="count"></span><button class="act" id="show">Reveal</button></div>
${cards}
<script>
const key="relay-phase3-votes";const votes=JSON.parse(localStorage.getItem(key)||"{}");
const secs=[...document.querySelectorAll("section")];
function draw(){let n=0,newWins=0;secs.forEach((s,i)=>{s.querySelectorAll(".side").forEach(b=>b.classList.toggle("on",votes[i]===b.dataset.pick));if(votes[i]){n++;if(votes[i]===s.dataset.new)newWins++;}});
document.getElementById("count").textContent=n+" of "+secs.length+" picked"+(document.body.classList.contains("shown")?" · new path won "+newWins+" of "+n:"");}
document.querySelectorAll(".side").forEach(b=>b.onclick=()=>{votes[b.dataset.i]=b.dataset.pick;localStorage.setItem(key,JSON.stringify(votes));draw();});
document.getElementById("show").onclick=()=>{document.body.classList.toggle("shown");draw();};draw();
</script></body></html>
`;
}

async function main() {
  for (const part of parts) {
    if (part === "research") await research();
    else if (part === "carousel") await carousel();
    else if (part === "prefer") await prefer();
    else throw new Error(`Unknown check "${part}": use research, carousel or prefer.`);
  }
  const passed = results.filter((c) => c.pass).length;
  out(`\n${passed}/${results.length} passed`);
  process.exitCode = passed === results.length ? 0 : 1;
}

main()
  .catch((e) => {
    out(`Check stopped: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  })
  .finally(() => void closeDb());
