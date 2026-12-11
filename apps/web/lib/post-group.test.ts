import { describe, expect, it } from "vitest";
import type { PlanItem } from "@relay/shared/schemas";
import { captionCheck, clock, groupOf, hourLabel, isCustom, setSharedCaption, sharedCaption, versionFor } from "./post-group";

const post = (o: Partial<PlanItem>): PlanItem => ({ id: "x", day: "Mon", time: "9:00", platform: "instagram", format: "Carousel", title: "Plan tomorrow tonight", status: "ready", ...o });
const cal = [
  post({ id: "ig", group: "g", caption: "Shared words" }),
  post({ id: "tt", group: "g", platform: "tiktok", caption: "Shared words" }),
  post({ id: "fb", group: "g", platform: "facebook", caption: "Facebook only", ownCaption: true }),
  post({ id: "solo", day: "Wed", caption: "Alone" }),
];

describe("post versions", () => {
  it("finds a post's versions by group, and a post with no group on its own", () => {
    expect(groupOf(cal, cal[0]).map((p) => p.id)).toEqual(["ig", "tt", "fb"]);
    expect(groupOf(cal, cal[3]).map((p) => p.id)).toEqual(["solo"]);
  });

  it("shares the caption of versions that haven't got their own", () => {
    const g = groupOf(cal, cal[0]);
    expect(sharedCaption(g)).toBe("Shared words");
    expect(isCustom(g, g[2])).toBe(true);
    expect(isCustom(g, g[0])).toBe(false);
    expect(isCustom([cal[3]], cal[3])).toBe(false);
  });

  it("changes the shared caption only on versions without their own", () => {
    const changes = setSharedCaption(groupOf(cal, cal[0]), "New words");
    expect([...changes]).toEqual([["ig", "New words"], ["tt", "New words"]]);
  });

  it("knows which caption is shared even when two versions differ", () => {
    const two = [post({ id: "tt", platform: "tiktok", group: "h", caption: "Own", ownCaption: true }), post({ id: "ig", group: "h", caption: "Shared" })];
    expect(sharedCaption(two)).toBe("Shared");
    expect(isCustom(two, two[0])).toBe(true);
  });

  it("makes a draft version for another platform without the first platform's settings", () => {
    const g = [post({ id: "a", caption: "Hi", ownCaption: true, instagram: { type: "reel" } })];
    const v = versionFor(g[0], g, "tiktok", "b", "g2");
    expect(v).toMatchObject({ id: "b", platform: "tiktok", group: "g2", caption: "Hi", status: "draft", day: "Mon", time: "9:00" });
    expect(v.instagram).toBeUndefined();
    expect(v.ownCaption).toBeUndefined();
  });

  it("checks length and hashtags against each platform", () => {
    expect(captionCheck("instagram", "a".repeat(2201))).toMatch(/Too long by 1/);
    expect(captionCheck("facebook", "#a #b #c #d #e #f")).toMatch(/6 hashtags/);
    expect(captionCheck("tiktok", "Short #focus")).toBeNull();
  });

  it("reads and writes times", () => {
    expect(clock("18:30")).toEqual({ h: 18, m: 30 });
    expect(hourLabel(18, 30)).toBe("6:30 PM");
    expect(hourLabel(9, 0, true)).toBe("9 AM");
    expect(hourLabel(0, 5)).toBe("12:05 AM");
  });
});
