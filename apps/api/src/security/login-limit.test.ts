import { expect, it } from "vitest";
import { LIMITS, LoginLimiter } from "./login-limit";

it("blocks one IP guessing a username's password, until the window passes", () => {
  let now = 0;
  const l = new LoginLimiter(() => now);
  for (let i = 0; i < LIMITS.perUserAndIp; i++) {
    l.check("10.0.0.1", "judge");
    l.fail("10.0.0.1", "judge");
  }
  expect(() => l.check("10.0.0.1", "judge")).toThrow(/Too many/);
  expect(() => l.check("10.0.0.1", "owner")).not.toThrow();
  now += 16 * 60_000;
  expect(() => l.check("10.0.0.1", "judge")).not.toThrow();
});

it("doesn't let a stranger lock someone else out by failing on purpose", () => {
  const l = new LoginLimiter(() => 0);
  for (let i = 0; i < LIMITS.perUserAndIp * 3; i++) l.fail("6.6.6.6", "judge");
  expect(() => l.check("6.6.6.6", "judge")).toThrow(/Too many/);
  expect(() => l.check("10.0.0.2", "judge")).not.toThrow();
});

it("still caps guessing spread over many IPs", () => {
  const l = new LoginLimiter(() => 0);
  for (let i = 0; i < LIMITS.perUsername; i++) l.fail(`10.0.${Math.floor(i / 250)}.${i % 250}`, "judge");
  expect(() => l.check("10.9.9.9", "judge")).toThrow(/Too many/);
});

it("blocks one IP trying many usernames", () => {
  const l = new LoginLimiter(() => 0);
  for (let i = 0; i < LIMITS.perIp; i++) l.check("1.2.3.4", `user${i}`);
  expect(() => l.check("1.2.3.4", "someone-else")).toThrow(/Too many/);
});

it("forgets a username's failures from that IP once it signs in", () => {
  const l = new LoginLimiter(() => 0);
  for (let i = 0; i < LIMITS.perUserAndIp - 1; i++) l.fail("ip", "judge");
  l.succeed("ip", "judge");
  l.fail("ip", "judge");
  expect(() => l.check("ip", "judge")).not.toThrow();
});
