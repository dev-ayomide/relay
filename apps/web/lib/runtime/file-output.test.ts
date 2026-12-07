import { describe, expect, it } from "vitest";
import { blankProject } from "@/lib/runtime/blank";
import { fileOutput } from "./file-output";

const base = () => blankProject({ name: "Tempo", url: "tempo.so" });

describe("fileOutput (tool results → project)", () => {
  it("replaces the calendar with a new plan", () => {
    const items = [{ id: "a", day: "Mon" as const, time: "8:30", platform: "tiktok" as const, format: "Reel", title: "One", status: "draft" as const }];
    const p = fileOutput({ ...base(), calendar: [{ ...items[0], id: "old" }] }, { toolCallId: "c1", name: "plan_week", output: { summary: "", items } });
    expect(p.calendar).toEqual(items);
  });

  it("adds copy to the top of the library, newest first, with stable ids", () => {
    let p = fileOutput(base(), { toolCallId: "c1", name: "write_copy", output: { title: "Hooks", items: ["a", "b"] } });
    p = fileOutput(p, { toolCallId: "c2", name: "write_copy", output: { title: "Captions", items: ["c"] } });
    expect(p.library?.map((x) => [x.id, x.text, x.batch])).toEqual([
      ["c2-0", "c", "Captions"],
      ["c1-0", "a", "Hooks"],
      ["c1-1", "b", "Hooks"],
    ]);
  });

  it("keeps the latest research and ignores tools with nothing to file", () => {
    const p = fileOutput(base(), { toolCallId: "c1", name: "scout_niche", output: { posts: [], patterns: [], hashtags: ["deepwork"] } });
    expect(p.research).toMatchObject({ hashtags: ["deepwork"], posts: [] });
    expect(fileOutput(p, { toolCallId: "c2", name: "read_site", output: {} })).toBe(p);
  });
});
