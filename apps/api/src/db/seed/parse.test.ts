import { expect, it } from "vitest";
import { parseLogins } from "./index";

it("reads logins, roles and passwords that contain colons", () => {
  expect(parseLogins("Alice:pass:word1:owner, bob:longpassword")).toEqual([
    { username: "alice", password: "pass:word1", role: "owner" },
    { username: "bob", password: "longpassword", role: "judge" },
  ]);
  expect(parseLogins("Alice:pass:word1:owner\nbob:longpassword\ncarol:another-pass:judge")).toEqual([
    { username: "alice", password: "pass:word1", role: "owner" },
    { username: "bob", password: "longpassword", role: "judge" },
    { username: "carol", password: "another-pass", role: "judge" },
  ]);
  expect(parseLogins(undefined)).toEqual([]);
});

it("keeps commas in passwords when logins are on separate lines", () => {
  expect(parseLogins("judge:comma,in-it\nowner:another-one:owner")).toEqual([
    { username: "judge", password: "comma,in-it", role: "judge" },
    { username: "owner", password: "another-one", role: "owner" },
  ]);
});

it("refuses entries without a password, or with a short one", () => {
  expect(() => parseLogins("alice")).toThrow(/username and password/);
  expect(() => parseLogins("alice:short")).toThrow(/shorter than 8/);
});
