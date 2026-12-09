import { describe, expect, it } from "vitest";
import type { Brief, Draft, ProjectContext } from "@relay/shared/schemas";
import { banned, checkDraft, overlap } from "./checks";
import { choose, draftContent, type Ask } from "./service";
import { textsOf } from "./repository";

const brief = (o: Partial<Brief> = {}): Brief => ({
  topic: "deep work timers",
  platform: "instagram",
  format: "video",
  audience: "Developers who lose afternoons to meetings",
  promise: "One timer habit that protects two focus hours",
  proof: [{ text: "Users average 2.4 focus hours a day after a week", source: "site" }],
  signal: "watch",
  metric: "3-second hold",
  target: "above the account's usual 40%",
  avoid: [],
  ...o,
});

const draft = (o: Partial<Draft> = {}): Draft => ({
  angle: "The confession",
  idea: "Admit the bad habit first",
  experiment: false,
  hook: "I lost every afternoon to meetings",
  parts: [
    { text: "I lost every afternoon", say: "I lost every afternoon to meetings." },
    { text: "Then I blocked two hours", say: "So I blocked two hours before lunch." },
    { text: "Here's the timer I use", say: "Here's the timer I use." },
  ],
  caption: "Two hours, every morning, no meetings.",
  hashtags: ["deepwork"],
  claims: [],
  ...o,
});

const run = (d: Draft, o: { b?: Brief; rules?: string[]; recent?: string[]; siblings?: Draft[] } = {}) =>
  Object.fromEntries(checkDraft({ draft: d, brief: o.b ?? brief(), rules: o.rules ?? [], recent: o.recent ?? [], siblings: o.siblings ?? [d] }).map((c) => [c.id, c]));

describe("checks in code", () => {
  it("passes a clean video draft", () => {
    expect(Object.values(run(draft())).every((c) => c.ok)).toBe(true);
  });

  it("catches a long hook, too many hashtags and too few slides", () => {
    const c = run(draft({ hook: "This is the hook that just keeps going and going past ten words", hashtags: ["a", "b", "c", "d", "e", "f"], parts: [{ text: "One", say: "" }] }), {
      b: brief({ format: "carousel" }),
    });
    expect(c.length.ok).toBe(false);
    expect(c.length.note).toMatch(/Hook is 13 words/);
    expect(c.length.note).toMatch(/6 hashtags/);
    expect(c.length.note).toMatch(/1 slides/);
    expect(c.safe_zone).toBeUndefined();
    expect(c.voice).toBeUndefined();
  });

  it("keeps on-screen text out from under the buttons", () => {
    const parts = [...draft().parts];
    parts[1] = { text: "This on-screen line is far too long to sit in the middle of a phone screen", say: "x" };
    expect(run(draft({ parts })).safe_zone.ok).toBe(false);
  });

  it("reads banned words and emoji out of free-text rules", () => {
    expect(banned(["Never say 'hustle' or “grind”", "No emoji", "Keep it calm"])).toEqual({ terms: ["hustle", "grind"], emoji: true });
    const c = run(draft({ caption: "Less hustle, more focus 🚀" }), { rules: ["Never say 'hustle'", "No emoji"] });
    expect(c.brand.ok).toBe(false);
    expect(c.brand.note).toMatch(/hustle/);
    expect(c.brand.note).toMatch(/emoji/);
    expect(run(draft({ caption: "Hustler energy" }), { rules: ["Never say 'hustle'"] }).brand.ok).toBe(true);
  });

  it("flags a repeat of a recent post and twin angles", () => {
    expect(run(draft(), { recent: ["i lost every afternoon to meetings, here's how i fixed it"] }).repeat.ok).toBe(false);
    const mine = draft();
    const twin = draft({ angle: "The other one", hook: "I lost every afternoon to my meetings" });
    const c = run(mine, { siblings: [mine, twin] });
    expect(c.repeat.note).toMatch(/The other one/);
    expect(overlap("a b c d", "w x y z")).toBe(0);
  });

  it("needs proof for statistics and superlatives", () => {
    expect(run(draft({ caption: "Users focus 40% longer. The best timer." })).claims.note).toMatch(/“40%”, “the best”/);
    const backed = draft({ caption: "2.4x more focus", claims: [{ text: "2.4x more focus", proof: "Users average 2.4 focus hours a day after a week" }] });
    expect(run(backed).claims.ok).toBe(true);
    const made_up = draft({ claims: [{ text: "Used by 10,000 teams", proof: "our growth numbers" }] });
    expect(run(made_up).claims.note).toMatch(/no proof in the brief/);
  });

  it("wants the hook spoken on the first frame", () => {
    const parts = [{ text: "I lost every afternoon", say: "" }, ...draft().parts.slice(1)];
    expect(run(draft({ parts })).voice.ok).toBe(false);
    const other = [{ text: "I lost every afternoon", say: "Let me tell you about timers." }, ...draft().parts.slice(1)];
    expect(run(draft({ parts: other })).voice.ok).toBe(false);
  });
});

const project: ProjectContext = { id: "p1", name: "Tempo", url: "https://tempo.so", tagline: "Focus timer", connected: ["instagram"], rules: ["Never say 'hustle'"] };

/** A fake model: answers each kind of call from a script, and records the calls. */
function fake(script: { drafts: Draft[][]; reviews: { score: number; fixes: string[] }[][]; pick?: number }) {
  const calls: { kind: string; prompt: string }[] = [];
  let d = 0;
  let r = 0;
  const ask: Ask = async ({ prompt, reader }) => {
    if (reader) {
      calls.push({ kind: "critic", prompt });
      const reviews = script.reviews[r++].map((x) => ({ ...x, works: "Clear promise" }));
      return { reviews, pick: script.pick ?? 1, why: "Strongest first second" } as never;
    }
    calls.push({ kind: d === 0 ? "draft" : "fix", prompt });
    return { drafts: script.drafts[d++] } as never;
  };
  return { ask, calls };
}

/** A draft whose first beat says its hook, as the voice check wants. */
const angle = (name: string, hook: string, o: Partial<Draft> = {}) => draft({ angle: name, hook, parts: [{ text: hook, say: hook }, ...draft().parts.slice(1)], ...o });
const three = (o: Partial<Draft>[] = []) => [
  angle("A", "I lost every afternoon to meetings", o[0]),
  angle("B", "Two hours that never get booked", o[1]),
  angle("C", "What if your calendar said no", { experiment: true, ...o[2] }),
];

describe("the quality path", () => {
  it("stops after one read when everything passes", async () => {
    const { ask, calls } = fake({ drafts: [three()], reviews: [[{ score: 8, fixes: [] }, { score: 7, fixes: [] }, { score: 9, fixes: [] }]], pick: 3 });
    const r = await draftContent(ask, { brief: brief(), project, recent: [] });
    expect(calls.map((c) => c.kind)).toEqual(["draft", "critic"]);
    expect(r.rounds).toBe(0);
    expect(r.chosen).toBe(2);
    expect(r.why).toBe("Strongest first second");
  });

  it("rewrites only the drafts that failed, keeping their angle", async () => {
    const bad = { caption: "Stop the hustle." };
    const fixed = angle("renamed by the model", "Two hours that never get booked", { caption: "Protect two hours." });
    const { ask, calls } = fake({
      drafts: [three([{}, bad]), [fixed]],
      reviews: [
        [{ score: 8, fixes: [] }, { score: 8, fixes: [] }, { score: 7, fixes: [] }],
        [{ score: 8, fixes: [] }, { score: 9, fixes: [] }, { score: 7, fixes: [] }],
      ],
    });
    const r = await draftContent(ask, { brief: brief(), project, recent: [] });
    expect(calls.map((c) => c.kind)).toEqual(["draft", "critic", "fix", "critic"]);
    expect(calls[2].prompt).toMatch(/brand: Uses “hustle”/);
    expect(r.angles[1].angle).toBe("B");
    expect(r.angles[1].caption).toBe("Protect two hours.");
    expect(r.rounds).toBe(1);
    expect(r.chosen).toBe(1);
  });

  it("gives up after two fix rounds and never picks a failing draft over a passing one", async () => {
    const bad = { caption: "Stop the hustle." };
    const { ask, calls } = fake({
      drafts: [three([bad]), [angle("A", "I lost every afternoon to meetings", bad)], [angle("A", "I lost every afternoon to meetings", bad)]],
      reviews: [0, 1, 2].map(() => [{ score: 10, fixes: [] }, { score: 6, fixes: [] }, { score: 5, fixes: [] }]),
      pick: 1,
    });
    const r = await draftContent(ask, { brief: brief(), project, recent: [] });
    expect(calls.filter((c) => c.kind === "fix")).toHaveLength(2);
    expect(r.rounds).toBe(2);
    expect(r.angles[0].checks.find((c) => c.id === "brand")?.ok).toBe(false);
    expect(r.chosen).toBe(1);
    expect(r.why).toBe("Clear promise");
  });

  it("strips # from hashtags", async () => {
    const { ask } = fake({ drafts: [three([{ hashtags: ["#deepwork", "##focus"] }])], reviews: [[{ score: 8, fixes: [] }, { score: 8, fixes: [] }, { score: 8, fixes: [] }]] });
    const r = await draftContent(ask, { brief: brief(), project, recent: [] });
    expect(r.angles[0].hashtags).toEqual(["deepwork", "focus"]);
  });

  it("chooses by score, with the critic's pick breaking ties", () => {
    const d = (score: number, ok = true) => ({ ...draft(), score, fixes: [], checks: [{ id: "length" as const, ok }] });
    expect(choose([d(7), d(9), d(9)], 2)).toBe(2);
    expect(choose([d(10, false), d(6), d(5)], 0)).toBe(1);
    expect(choose([d(4, false), d(6, false)], 0)).toBe(1);
  });
});

describe("recent words", () => {
  it("reads hooks and captions out of saved work", () => {
    expect(textsOf("copy", { items: ["one", "two"] })).toEqual(["one", "two"]);
    expect(textsOf("draft", { angles: [{ hook: "h0", caption: "c0" }, { hook: "h1", caption: "c1" }], chosen: 1 })).toEqual(["h1", "c1"]);
    expect(textsOf("video", { caption: "x" })).toEqual([]);
  });
});
