import { describe, expect, it } from "vitest";
import type { PlanItem } from "@relay/shared/schemas";
import { datesIn, emptyDays, judge, loginsExpiring, postAboveNormal, savedDates, versusNormal, watchedHits, type Candidate } from "./judge";

const c = (id: string, score: number, kind = "k"): Candidate => ({ id, kind, key: `${kind}:${id}`, importance: score, urgency: 1, certainty: 1 });
const none = { sentToday: 0, recentKeys: new Set<string>(), dismissed: new Map<string, number>() };

describe("judge", () => {
  it("sends the best three and holds the fourth", () => {
    const v = judge([c("a", 0.5), c("b", 0.9), c("c", 0.7), c("d", 0.6)], none);
    expect(v.filter((x) => x.to === "suggest").map((x) => x.id)).toEqual(["b", "c", "d"]);
    expect(v.find((x) => x.id === "a")).toMatchObject({ to: "hold" });
  });

  it("counts what already went out today", () => {
    const v = judge([c("a", 0.9)], { ...none, sentToday: 3 });
    expect(v[0]).toMatchObject({ to: "hold", reason: "Today's 3 suggestions have already gone out." });
  });

  it("drops anything under 0.40", () => {
    expect(judge([c("a", 0.39)], none)[0]).toMatchObject({ to: "drop" });
    expect(judge([c("a", 0.4)], none)[0]).toMatchObject({ to: "suggest" });
  });

  it("drops a repeat, in the same batch or from earlier in the week", () => {
    const twice = judge([c("a", 0.9), { ...c("b", 0.8), key: "k:a" }], none);
    expect(twice.map((x) => x.to)).toEqual(["suggest", "drop"]);
    expect(judge([c("a", 0.9)], { ...none, recentKeys: new Set(["k:a"]) })[0]).toMatchObject({ to: "drop", reason: "Already raised this week." });
  });

  it("lowers a kind the user dismissed before", () => {
    const v = judge([c("a", 0.7, "empty_days")], { ...none, dismissed: new Map([["empty_days", 1]]) });
    expect(v[0]).toMatchObject({ to: "drop", score: 0.35 });
  });
});

describe("detectors", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  const post = (id: string, views: number, at = "2026-12-10T12:00:00Z") => ({ id, caption: `post ${id}`, at, views, likes: 1, comments: 0, shares: 0 });

  it("compares a post with the median of the account's other posts", () => {
    const others = [post("1", 100), post("2", 200), post("3", 300), post("4", 400)];
    expect(versusNormal(post("x", 750), [...others, post("x", 750)])).toMatchObject({ vsNormal: 3, normal: 250, by: "views" });
    expect(versusNormal(post("x", 750), others.slice(0, 2)).vsNormal).toBeUndefined();
  });

  it("raises a post at twice normal, not one at 1.9×", () => {
    const base = { postId: "p", platform: "instagram", title: "Plan your week", hours: 24, value: 500, normal: 250, by: "views" };
    expect(postAboveNormal({ ...base, vsNormal: 2 })).toMatchObject({ kind: "post_above_normal", key: "post_above_normal:p", certainty: 0.9 });
    expect(postAboveNormal({ ...base, vsNormal: 1.9 })).toBeNull();
  });

  it("raises 3 or more empty days", () => {
    const item = (day: PlanItem["day"]): PlanItem => ({ id: day, day, time: "9:00", platform: "tiktok", format: "Reel", title: "x", status: "draft" });
    expect(emptyDays(["Mon", "Tue", "Wed", "Thu"].map((d) => item(d as PlanItem["day"])))).toMatchObject({ summary: "3 days this week have nothing planned: Fri, Sat, Sun." });
    expect(emptyDays(["Mon", "Tue", "Wed", "Thu", "Fri"].map((d) => item(d as PlanItem["day"])))).toBeNull();
  });

  it("reads dates in saved facts and raises those within 14 days", () => {
    expect(datesIn("Launch on 20 Dec, webinar January 5th", now).map((d) => d.toISOString().slice(0, 10))).toEqual(["2026-12-20", "2027-01-05"]);
    const raised = savedDates([{ id: "m1", text: "Launch on 20 Dec" }, { id: "m2", text: "Retreat in March 3" }], now);
    expect(raised).toHaveLength(1);
    expect(raised[0]).toMatchObject({ summary: "“Launch on 20 Dec” is in 9 days.", urgency: 0.65 });
  });

  it("raises a Meta login that expires within a week", () => {
    const soon = loginsExpiring([{ platform: "instagram", handle: "@tempo", expiresAt: new Date("2026-12-13T12:00:00Z") }], now);
    expect(soon[0]).toMatchObject({ kind: "login_expiring", urgency: 1 });
    expect(loginsExpiring([{ platform: "instagram", handle: "@tempo", expiresAt: new Date("2027-01-30T00:00:00Z") }], now)).toEqual([]);
  });

  it("raises a watched account's recent hit once", () => {
    const posts = [post("1", 100), post("2", 120), post("3", 90), post("4", 110), post("hit", 900)];
    const hits = watchedHits("rival", posts, new Set(), now);
    expect(hits.map((h) => h.key)).toEqual(["watched_hit:rival:hit"]);
    expect(watchedHits("rival", posts, new Set(["hit"]), now)).toEqual([]);
  });
});
