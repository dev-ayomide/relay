import { describe, expect, it } from "vitest";
import { routeIntent } from "./actions";

describe("routeIntent (offline mode)", () => {
  it("keeps the order the user asked in", () => {
    expect(routeIntent("plan my week, then write captions")).toEqual(["plan", "captions"]);
    expect(routeIntent("write hooks and then plan the week")).toEqual(["captions", "plan"]);
  });

  it("folds 'post it' into making a video, which already ends in an approval", () => {
    expect(routeIntent("make a video and post it")).toEqual(["create"]);
  });

  it("treats writing a script as copy, not a render", () => {
    expect(routeIntent("write a script for a video idea")).toEqual(["captions"]);
  });

  it("answers anything it can't map", () => {
    expect(routeIntent("hello there")).toEqual(["answer"]);
  });
});
