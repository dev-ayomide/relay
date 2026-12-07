import { describe, expect, it } from "vitest";
import { AppError } from "@/http/errors";
import { explain, optional } from "./attempt";

const boom = new Error("boom");
const fail = () => Promise.reject(boom);

describe("optional", () => {
  it("gives undefined on failure", async () => expect(await optional("Voiceover", fail)).toBeUndefined());
  it("still throws when the visitor stopped the run", () => expect(optional("Voiceover", fail, AbortSignal.abort())).rejects.toBe(boom));
});

describe("explain", () => {
  it("wraps an unexpected error and keeps its cause", () => expect(explain("Try again.", fail)).rejects.toMatchObject({ code: "upstream", message: "Try again.", cause: boom }));
  it("leaves an AppError alone", async () => {
    const known = new AppError("not_found", "Gone.");
    await expect(explain("Try again.", () => Promise.reject(known))).rejects.toBe(known);
  });
});
