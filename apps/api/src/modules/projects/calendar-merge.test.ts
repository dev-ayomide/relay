import { expect, it } from "vitest";
import type { PlanItem } from "@relay/shared/schemas";
import { keepServerPosts } from "./calendar-merge";

const item = (id: string, extra: Partial<PlanItem> = {}): PlanItem => ({ id, day: "Mon", time: "18:00", platform: "instagram", format: "Reel", title: id, status: "ready", ...extra });
const scheduled = { id: "post-1", at: "2026-12-14T17:00:00.000Z", status: "scheduled" as const };

it("keeps a waiting post exactly as approved, whatever the browser sent", () => {
  const server = [item("a", { status: "scheduled", caption: "Approved", post: scheduled })];
  const browser = [item("a", { day: "Wed", caption: "Edited later", status: "ready" })];
  expect(keepServerPosts(server, browser)).toEqual(server);
});

it("puts back a waiting post the browser dropped", () => {
  const server = [item("a", { status: "scheduled", post: scheduled }), item("b")];
  expect(keepServerPosts(server, [item("b")]).map((x) => x.id)).toEqual(["b", "a"]);
});

it("keeps the record of a post that went out, and lets the rest be edited", () => {
  const posted = { ...scheduled, status: "published" as const, url: "https://instagram.com/p/1" };
  const server = [item("a", { status: "posted", post: posted })];
  const out = keepServerPosts(server, [item("a", { title: "Renamed", status: "ready" })]);
  expect(out[0]).toMatchObject({ title: "Renamed", status: "posted", post: posted });
});

it("drops a post the browser made up, and its scheduled status", () => {
  const out = keepServerPosts([item("a")], [item("a", { status: "scheduled", post: scheduled })]);
  expect(out[0].post).toBeUndefined();
  expect(out[0].status).toBe("ready");
});

it("lets a cancelled post's entry be dropped", () => {
  const server = [item("a", { post: { ...scheduled, status: "cancelled" } })];
  expect(keepServerPosts(server, [])).toEqual([]);
});
