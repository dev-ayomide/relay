import { expect, it } from "vitest";
import { parseLogins } from "./index";

it("reads logins, roles and passwords that contain colons", () => {
  expect(parseLogins("Alice:pass:word1:owner, bob:longpassword\ncarol:another-pass:judge")).toEqual([
    { username: "alice", password: "pass:word1", role: "owner" },
    { username: "bob", password: "longpassword", role: "judge" },
    { username: "carol", password: "another-pass", role: "judge" },
  ]);
  expect(parseLogins(undefined)).toEqual([]);
});

it("refuses entries without a password, or with a short one", () => {
  expect(() => parseLogins("alice")).toThrow(/username and password/);
  expect(() => parseLogins("alice:short")).toThrow(/shorter than 8/);
});
