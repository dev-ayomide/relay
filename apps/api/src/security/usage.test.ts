import { expect, it } from "vitest";
import { DAILY, Usage } from "./usage";

it("caps bursts per user, not per visitor-supplied cookie or IP", () => {
  let now = 0;
  const u = new Usage(() => now, () => "2026-12-10");
  for (let i = 0; i < 12; i++) u.take("judge-1", "judge");
  expect(() => u.take("judge-1", "judge")).toThrow(/a lot of requests/);
  expect(() => u.take("judge-2", "judge")).not.toThrow();
  now += 61_000;
  expect(() => u.take("judge-1", "judge")).not.toThrow();
});

it("caps a day's runs by role, and resets the next day", () => {
  let now = 0;
  let day = "2026-12-10";
  const u = new Usage(() => (now += 10_000), () => day);
  for (let i = 0; i < DAILY.judge; i++) u.take("j", "judge");
  expect(() => u.take("j", "judge")).toThrow(/today's limit/);
  for (let i = 0; i < DAILY.judge + 1; i++) u.take("o", "owner");
  day = "2026-12-11";
  expect(() => u.take("j", "judge")).not.toThrow();
});
