import { describe, expect, it } from "vitest";
import type { MediaSet, ProjectContext } from "@relay/shared/schemas";
import { fromSet, fromText, reviewPiece, splitCaption } from "./review";
import type { Ask } from "./service";

const project: ProjectContext = { id: "p1", name: "Tempo", url: "https://tempo.so", tagline: "Focus timer", connected: [], rules: ['Never say "hustle"'] };

const set: MediaSet = {
  id: "ms_abc123",
  kind: "carousel",
  title: "Two hours back",
  caption: "Block two hours before lunch.\n\n#deepwork #focus",
  slides: [1, 2, 3, 4].map((n) => ({ url: `https://b.example/s${n}.jpg`, text: n === 2 ? "Cut 90% of meetings" : `Slide ${n}` })),
  accent: "#336699",
  createdAt: "2026-12-01T00:00:00Z",
};

/** A critic that records what it was given and answers with a fixed review. */
function critic(answer: { score: number; rubric: { label: string; score: number; note: string }[]; fixes: { at: number; kind: "fix" | "keep" | "try"; text: string }[] }) {
  const seen: { prompt: string; images?: string[]; reader?: boolean }[] = [];
  const ask: Ask = async ({ prompt, images, reader }) => {
    seen.push({ prompt, images, reader });
    return { summary: "Good bones; lead with the number.", ...answer } as never;
  };
  return { ask, seen };
}

describe("review_content for written and drawn work", () => {
  it("splits hashtags from a caption", () => {
    expect(splitCaption("Two hours back. #deepwork\n\n#focus #tempo_app")).toEqual({ text: "Two hours back.", hashtags: ["deepwork", "focus", "tempo_app"] });
  });

  it("reads a carousel as slides, with the images attached and failed checks passed on", async () => {
    const { ask, seen } = critic({ score: 75, rubric: [{ label: "Hook", score: 6, note: "a" }, { label: "Clarity", score: 8, note: "b" }, { label: "Design", score: 9, note: "c" }], fixes: [{ at: 9, kind: "fix", text: "Cut it" }] });
    const r = await reviewPiece(ask, { piece: fromSet(set, "instagram"), project, recent: [] });
    expect(seen[0].reader).toBe(true);
    expect(seen[0].images).toHaveLength(4);
    expect(seen[0].prompt).toContain("Slide 2: Cut 90% of meetings");
    // A statistic with no proof fails the claims check, and the critic is told so.
    expect(r.checks?.find((c) => c.id === "claims")?.ok).toBe(false);
    expect(seen[0].prompt).toMatch(/claims: Says “90%”/);
    expect(r.slides).toHaveLength(4);
    // Scored out of 10 by mistake: rescaled. A fix past the last slide is pulled back onto it.
    expect(r.rubric.map((x) => x.score)).toEqual([60, 80, 90]);
    expect(r.fixes[0].at).toBe(4);
  });

  it("reads pasted text as paragraphs and catches the brand's banned words", async () => {
    const { ask, seen } = critic({ score: 55, rubric: [{ label: "Hook", score: 50, note: "a" }, { label: "Voice", score: 40, note: "b" }, { label: "CTA", score: 70, note: "c" }], fixes: [] });
    const piece = fromText("Stop the hustle.\n\nBlock two hours.\n\n#deepwork", "facebook");
    expect(piece.draft.parts.map((p) => p.text)).toEqual(["Stop the hustle.", "Block two hours."]);
    expect(piece.draft.hashtags).toEqual(["deepwork"]);
    const r = await reviewPiece(ask, { piece, project, recent: ["Stop the hustle. Block two hours."] });
    const failed = Object.fromEntries(r.checks!.filter((c) => !c.ok).map((c) => [c.id, c.note]));
    expect(failed.brand).toContain("hustle");
    expect(failed.repeat).toBeDefined();
    expect(seen[0].images).toBeUndefined();
    expect(r.slides).toBeUndefined();
  });

  it("puts a pasted script's paragraphs in the voiceover", () => {
    const p = fromText("Here's the fix.\n\nTwo hours, no meetings.", "tiktok", "video");
    expect(p.draft.parts).toEqual([{ text: "", say: "Here's the fix." }, { text: "", say: "Two hours, no meetings." }]);
  });
});
