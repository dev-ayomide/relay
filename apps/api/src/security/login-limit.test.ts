import { expect, it } from "vitest";
import { LIMITS, LoginLimiter } from "./login-limit";

it("blocks a username after repeated failures, from any IP, until the window passes", () => {
  let now = 0;
  const l = new LoginLimiter(() => now);
  for (let i = 0; i < LIMITS.perUsername; i++) {
    l.check(`10.0.0.${i}`, "judge");
    l.fail(`10.0.0.${i}`, "judge");
  }
  expect(() => l.check("10.0.0.99", "judge")).toThrow(/Too many/);
  expect(() => l.check("10.0.0.99", "owner")).not.toThrow();
  now += 16 * 60_000;
  expect(() => l.check("10.0.0.99", "judge")).not.toThrow();
});

it("blocks one IP trying many usernames", () => {
  const l = new LoginLimiter(() => 0);
  for (let i = 0; i < LIMITS.perIp; i++) l.check("1.2.3.4", `user${i}`);
  expect(() => l.check("1.2.3.4", "someone-else")).toThrow(/Too many/);
});

it("forgets a username's failures once it signs in", () => {
  const l = new LoginLimiter(() => 0);
  for (let i = 0; i < LIMITS.perUsername - 1; i++) l.fail("ip", "judge");
  l.succeed("judge");
  l.fail("ip", "judge");
  expect(() => l.check("ip2", "judge")).not.toThrow();
});
