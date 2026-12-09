import { describe, expect, it } from "vitest";
import { normalizeScores } from "@/modules/content/review";
import { parseTracking } from "@/integrations/media/meta-media";

describe("normalizeScores", () => {
  it("rescales rubric lines given out of 10 when the overall score is out of 100", () => {
    const r = normalizeScores({ score: 34, rubric: [{ score: 3 }, { score: 6 }, { score: 2 }] });
    expect(r.rubric.map((x) => x.score)).toEqual([30, 60, 20]);
  });

  it("leaves 0-100 lines alone and clamps out-of-range values", () => {
    expect(normalizeScores({ score: 72, rubric: [{ score: 58 }, { score: 81 }] }).rubric.map((x) => x.score)).toEqual([58, 81]);
    expect(normalizeScores({ score: 140, rubric: [{ score: -5 }, { score: 50 }] })).toMatchObject({ score: 100, rubric: [{ score: 0 }, { score: 50 }] });
  });
});

describe("parseTracking (SAM 3.1 output)", () => {
  const frame = (n: number, boxes: string) => `<${n}f>${boxes}`;
  const box = (x1: number, y1: number, x2: number, y2: number) => `<|box;x1=${x1};y1=${y1};x2=${x2};y2=${y2};w=100;h=100|><|mask;x=0;y=0;data=!abc|>`;

  it("finds the first frame, how often it's visible and how big it is", () => {
    const text = [frame(0, ""), frame(1, `0${box(0, 0, 9, 9)}`), frame(2, `0${box(0, 0, 49, 49)},1${box(0, 0, 9, 9)}`), frame(3, "")].join("\n");
    expect(parseTracking(text, "phone")).toEqual({ concept: "phone", frames: 4, seenFrames: 2, firstFrame: 1, avgArea: (0.01 + 0.25) / 2 });
  });

  it("reports an object that never appears", () => {
    expect(parseTracking([frame(0, ""), frame(1, "")].join("\n"), "cup")).toMatchObject({ frames: 2, seenFrames: 0, firstFrame: null, avgArea: 0 });
  });
});
