import { describe, expect, it } from "vitest";
import { applyEdit, findPost } from "./calendar";
import type { PlanItem } from "./schemas";

const post = (o: Partial<PlanItem>): PlanItem => ({ id: "x", day: "Mon", time: "9:00", platform: "instagram", format: "Carousel", title: "A title", status: "ready", ...o });
const week = [
  post({ id: "a", day: "Mon", title: "The timer killed my debug" }),
  post({ id: "b", day: "Wed", platform: "tiktok", title: "Two hours before lunch" }),
  post({ id: "c", day: "Wed", platform: "instagram", title: "Planned blocks beat timers" }),
];

describe("calendar edits", () => {
  it("finds a post by day, then platform or title words", () => {
    expect(findPost(week, { day: "Mon" })).toBe(0);
    expect(findPost(week, { day: "Wed" })).toBe("many");
    expect(findPost(week, { day: "Wed", platform: "tiktok" })).toBe(1);
    expect(findPost(week, { day: "Wed", title: "the planned blocks one" })).toBe(2);
    expect(findPost(week, { day: "Fri" })).toBe("none");
  });

  it("changes one post and leaves the rest, keeping its id and status", () => {
    const after = applyEdit(week, { op: "update", match: { day: "Wed", platform: "tiktok" }, set: { day: "Thu", time: "18:00" } });
    expect(after[1]).toMatchObject({ id: "b", day: "Thu", time: "18:00", status: "ready" });
    expect([after[0], after[2]]).toEqual([week[0], week[2]]);
  });

  it("adds a draft and removes only the one named", () => {
    const added = applyEdit(week, { op: "add", post: { id: "n", day: "Fri", time: "8:30", platform: "facebook", format: "Image", title: "New" } });
    expect(added).toHaveLength(4);
    expect(added[3]).toMatchObject({ id: "n", status: "draft" });
    expect(applyEdit(week, { op: "remove", match: { day: "Mon" } }).map((p) => p.id)).toEqual(["b", "c"]);
  });

  it("does nothing when the post can't be told apart", () => {
    expect(applyEdit(week, { op: "remove", match: { day: "Wed" } })).toBe(week);
  });

  it("changes a caption and keeps the post's other fields", () => {
    const withExtras = [post({ id: "a", group: "g", caption: "Old", instagram: { type: "reel" } })];
    const after = applyEdit(withExtras, { op: "update", match: { day: "Mon" }, set: { caption: "New" } });
    expect(after[0]).toMatchObject({ id: "a", group: "g", caption: "New", instagram: { type: "reel" } });
  });
});
