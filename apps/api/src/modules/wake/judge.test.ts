import { describe, expect, it } from "vitest";
import type { PlanItem } from "@relay/shared/schemas";
import { agentSuggestion, datesIn, emptyDays, followUpDue, judge, loginsExpiring, postAboveNormal, savedDates, topicHits, versusNormal, watchedHits, THRESHOLD, type Candidate } from "./judge";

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

describe("the agent's own signals", () => {
  const score = (r: { importance: number; urgency: number; certainty: number }) => r.importance * r.urgency * r.certainty;

  it("scores every suggestion timing above the threshold, and the same title as a repeat", () => {
    for (const when of ["today", "this_week", "whenever"] as const) expect(score(agentSuggestion({ title: "Reply to the launch thread", why: "It's getting comments.", when }))).toBeGreaterThanOrEqual(THRESHOLD);
    expect(agentSuggestion({ title: "Reply to the Launch thread!", why: "a", when: "today" }).key).toBe(agentSuggestion({ title: "reply to the launch thread", why: "b", when: "whenever" }).key);
  });

  it("raises a follow-up that passes the judge and keeps the chat it came from", () => {
    const r = followUpDue({ jobId: "j1", note: "Check how the carousel did", setOn: "Mon 14 Dec", threadId: "t1" });
    expect(score(r)).toBeGreaterThanOrEqual(THRESHOLD);
    expect(r).toMatchObject({ kind: "follow_up", key: "follow_up:j1", payload: { threadId: "t1" } });
  });

  it("finds a new post far above the rest of a topic's results, once", () => {
    const now = new Date("2026-12-12T10:00:00Z");
    const posts = [100, 120, 90, 110, 105].map((v, i) => ({ id: `p${i}`, caption: "x", views: v, likes: 1, comments: 0, shares: 0, at: "2026-12-11T10:00:00Z" }));
    const hit = { id: "big", caption: "Time blocking changed my week", views: 2000, likes: 9, comments: 1, shares: 1, at: "2026-12-11T20:00:00Z" };
    const old = { ...hit, id: "old", at: "2026-12-01T10:00:00Z" };
    const raised = topicHits("time blocking", [...posts, hit, old], new Set(), now);
    expect(raised.map((r) => r.key)).toEqual(["watched_topic:time blocking:big"]);
    expect(topicHits("time blocking", [...posts, hit], new Set(["big"]), now)).toEqual([]);
  });
});
