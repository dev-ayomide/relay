import type { Brief, Check, Draft } from "@relay/shared/schemas";

/**
 * The checks that don't need a model: what can be counted, matched or compared is checked in code,
 * so the critic spends its attention on what only a reader can judge.
 */

const CAPTION_MAX = { instagram: 2200, tiktok: 4000, facebook: 63206 } as const;
/** Instagram caps a post at five hashtags; the others have no hard cap, so these are our own limits. */
const HASHTAG_MAX = { instagram: 5, tiktok: 8, facebook: 5 } as const;
const PARTS = { video: [3, 8], carousel: [3, 10], post: [1, 5] } as const;
const HOOK_WORDS = 10;
/** About 45 seconds of speech. */
const SPOKEN_WORDS = 120;
const SLIDE_WORDS = 40;
/** On-screen text longer than this wraps into the bottom and right edges, under the caption and buttons. */
const ON_SCREEN_CHARS = 60;

/** The parts of a brief the checks read. A review of finished content has only these. */
export type CheckBrief = Pick<Brief, "platform" | "format" | "proof" | "avoid">;
export type CheckInput = { draft: Draft; brief: CheckBrief; rules: string[]; recent: string[]; siblings: Draft[] };

export function checkDraft({ draft, brief, rules, recent, siblings }: CheckInput): Check[] {
  const checks: Check[] = [length(draft, brief)];
  if (brief.format === "video") checks.push(safeZone(draft));
  checks.push(brand(draft, [...rules, ...brief.avoid]), repeat(draft, recent, siblings), claims(draft, brief));
  if (brief.format === "video") checks.push(voice(draft));
  return checks;
}

export const passes = (checks: Check[]) => checks.every((c) => c.ok);

const ok = (id: Check["id"]): Check => ({ id, ok: true });
const fail = (id: Check["id"], problems: string[]): Check => (problems.length ? { id, ok: false, note: problems.join(" ") } : ok(id));

export const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
const allText = (d: Draft) => [d.hook, ...d.parts.flatMap((p) => [p.text, p.say ?? ""]), d.caption].join("\n");

function length(d: Draft, b: CheckBrief): Check {
  const problems: string[] = [];
  const hook = words(d.hook).length;
  if (hook > HOOK_WORDS) problems.push(`Hook is ${hook} words; keep it to ${HOOK_WORDS}.`);
  if (d.caption.length > CAPTION_MAX[b.platform]) problems.push(`Caption is ${d.caption.length} characters; ${b.platform} allows ${CAPTION_MAX[b.platform]}.`);
  if (d.hashtags.length > HASHTAG_MAX[b.platform]) problems.push(`${d.hashtags.length} hashtags; use at most ${HASHTAG_MAX[b.platform]} on ${b.platform}.`);
  const [min, max] = PARTS[b.format];
  const unit = b.format === "video" ? "beats" : b.format === "carousel" ? "slides" : "paragraphs";
  if (d.parts.length < min || d.parts.length > max) problems.push(`${d.parts.length} ${unit}; a ${b.format} needs ${min} to ${max}.`);
  if (b.format === "video") {
    const spoken = d.parts.reduce((n, p) => n + words(p.say ?? "").length, 0);
    if (spoken > SPOKEN_WORDS) problems.push(`${spoken} spoken words is over 45 seconds; cut to ${SPOKEN_WORDS}.`);
  }
  if (b.format === "carousel") {
    const long = d.parts.findIndex((p) => words(p.text).length > SLIDE_WORDS);
    if (long >= 0) problems.push(`Slide ${long + 1} has ${words(d.parts[long].text).length} words; keep slides under ${SLIDE_WORDS}.`);
  }
  return fail("length", problems);
}

function safeZone(d: Draft): Check {
  const long = d.parts.map((p, i) => [i, p.text.length] as const).filter(([, n]) => n > ON_SCREEN_CHARS);
  return fail(
    "safe_zone",
    long.map(([i, n]) => `Beat ${i + 1}'s on-screen text is ${n} characters; over ${ON_SCREEN_CHARS} it runs under the caption and buttons.`),
  );
}

/**
 * Brand rules are free text, so only the parts code can be sure of are checked: quoted words a rule
 * forbids ("never say 'hustle'") and a ban on emoji. The critic reads the rest.
 */
export function banned(rules: string[]) {
  const terms = new Set<string>();
  let emoji = false;
  for (const rule of rules) {
    const r = rule.toLowerCase();
    if (!/\b(never|don'?t|do not|avoid|no|ban|banned|without)\b/.test(r)) continue;
    for (const m of rule.matchAll(/["“‘'`]([^"”’'`]{2,40})["”’'`]/g)) terms.add(m[1].toLowerCase().trim());
    if (/\bemojis?\b/.test(r)) emoji = true;
  }
  return { terms: [...terms], emoji };
}

function brand(d: Draft, rules: string[]): Check {
  const { terms, emoji } = banned(rules);
  const text = allText(d).toLowerCase();
  const problems = terms.filter((t) => new RegExp(`(^|[^\\p{L}\\p{N}])${escape(t)}($|[^\\p{L}\\p{N}])`, "u").test(text)).map((t) => `Uses “${t}”, which the brand rules forbid.`);
  if (emoji && /\p{Extended_Pictographic}/u.test(allText(d))) problems.push("Uses emoji; the brand rules say not to.");
  return fail("brand", problems);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function grams(s: string, n: number) {
  const w = words(s);
  const out = new Set<string>();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(" "));
  return out;
}

/** Shared word pairs over the smaller side's pairs: catches a hook reused inside a longer post. */
export function overlap(a: string, b: string, n = 2) {
  const A = grams(a, n);
  const B = grams(b, n);
  if (A.size < 2 || B.size < 2) return 0;
  let shared = 0;
  for (const g of A) if (B.has(g)) shared++;
  return shared / Math.min(A.size, B.size);
}

function repeat(d: Draft, recent: string[], siblings: Draft[]): Check {
  const problems: string[] = [];
  const past = recent.find((r) => overlap(d.hook, r) >= 0.7 || overlap(allText(d), r, 3) >= 0.5);
  if (past) problems.push(`Too close to an earlier post: “${past.slice(0, 80)}”.`);
  const twin = siblings.find((s) => s !== d && overlap(d.hook, s.hook) >= 0.6);
  if (twin) problems.push(`Hook is too close to the “${twin.angle}” angle; angles should be different ideas.`);
  return fail("repeat", problems);
}

/** Statistics and superlatives: the kinds of claim a viewer would believe and a platform could flag. */
const CLAIM = /\b\d+(?:[.,]\d+)?\s?(?:%|percent\b|x\b|×)|#1\b|\b(?:number one|the best|fastest|proven|guaranteed|clinically|scientifically)\b/giu;

function supported(proof: string | undefined, brief: CheckBrief) {
  if (!proof?.trim()) return false;
  const p = new Set(words(proof));
  return brief.proof.some((b) => {
    const w = words(b.text);
    return w.length > 0 && w.filter((x) => p.has(x)).length / Math.min(w.length, p.size) >= 0.5;
  });
}

function claims(d: Draft, brief: CheckBrief): Check {
  const problems: string[] = [];
  const backed = d.claims.filter((c) => supported(c.proof, brief));
  for (const c of d.claims) if (!backed.includes(c)) problems.push(`“${c.text.slice(0, 80)}” has no proof in the brief.`);
  const covered = new Set(backed.flatMap((c) => [...c.text.matchAll(CLAIM)].map((m) => m[0].toLowerCase())));
  const loose = [...new Set([...allText(d).matchAll(CLAIM)].map((m) => m[0].toLowerCase()))].filter((m) => !covered.has(m));
  if (loose.length) problems.push(`Says ${loose.map((m) => `“${m}”`).join(", ")} without proof.`);
  return fail("claims", problems);
}

/** Speech in the first seconds holds viewers: the first beat must say the hook out loud. */
function voice(d: Draft): Check {
  const said = d.parts[0]?.say;
  if (!said?.trim()) return fail("voice", ["The voiceover should start on the first frame; beat 1 says nothing."]);
  const hook = words(d.hook);
  const heard = new Set(words(said));
  const share = hook.length ? hook.filter((w) => heard.has(w)).length / hook.length : 1;
  return fail("voice", share >= 0.6 ? [] : ["Beat 1's voiceover should say the hook, so the first words match the first frame."]);
}
