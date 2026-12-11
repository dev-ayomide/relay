import { describe, expect, it } from "vitest";
import { publishApproval, publishDraft, publishInput } from "./publish";

describe("publish approval policy", () => {
  const ctx = (accounts: object) => ({ writer: {} as never, project: {} as never, accounts, origin: "http://localhost", timezone: "UTC", freshTikTok: async () => { throw new Error("unused"); }, memory: {} as never });
  const fb = { pageId: "1", name: "Page", token: "t" };
  const ig = { userId: "2", username: "u", token: "t" };
  const onlyFacebook = new Set(["facebook"]);
  const both = new Set(["facebook", "instagram"]);

  it("asks the user when the platform is allowed and linked", () => {
    expect(publishApproval(ctx({ facebook: fb }), onlyFacebook)({ platform: "facebook", caption: "c", visibility: "private" })).toBe("user-approval");
  });

  it("refuses platforms not allowed on the server, even when linked", () => {
    expect(publishApproval(ctx({ instagram: ig }), onlyFacebook)({ platform: "instagram", caption: "c", visibility: "public" })).toEqual({ type: "denied", reason: "Posting to Instagram is turned off on this server." });
  });

  it("refuses when no account is linked", () => {
    expect(publishApproval(ctx({}), onlyFacebook)({ platform: "facebook", caption: "c", visibility: "private" })).toEqual({ type: "denied", reason: "No Facebook account is linked." });
  });

  it("refuses private Instagram posts, which the API can't make", () => {
    expect(publishApproval(ctx({ instagram: ig }), both)({ platform: "instagram", caption: "c", visibility: "private" })).toEqual({ type: "denied", reason: "Instagram can't post privately through its API." });
  });

  it("asks the user about an Instagram post when the agent leaves visibility out", () => {
    const input = publishInput.parse({ platform: "instagram", caption: "c", jobId: "ms_abcdefghijklmnopqrstuv" });
    expect(publishApproval(ctx({ instagram: ig }), both)(input)).toBe("user-approval");
  });

  it("keeps a Facebook post a private draft when visibility is left out", () => {
    const input = publishInput.parse({ platform: "facebook", caption: "c" });
    expect(input.visibility).toBeUndefined();
    expect(publishDraft(input)).toBe(true);
    expect(publishDraft({ ...input, visibility: "public" })).toBe(false);
  });

  it("refuses photo posts on TikTok before asking", () => {
    const tt = { name: "tt", token: "t" };
    const r = publishApproval(ctx({ tiktok: tt }), new Set(["tiktok"]))({ platform: "tiktok", jobId: "ms_abcdefghijklmnopqrstuv", caption: "c", visibility: "private" });
    expect(r).toMatchObject({ type: "denied", reason: expect.stringMatching(/photos to TikTok/) });
  });

  it("is off by default: nothing posts until a platform is allowed", () => {
    expect(publishApproval(ctx({ facebook: fb }), new Set())({ platform: "facebook", caption: "c", visibility: "private" })).toMatchObject({ type: "denied" });
  });
});
