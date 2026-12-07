import { describe, expect, it } from "vitest";

// config/env reads the environment when first imported, so set it before the dynamic import below.
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-123";

describe("encrypted accounts cookie", async () => {
  const { seal, unseal, readAccounts, accountsCookie, publicAccounts } = await import("./session");
  const accounts = { facebook: { pageId: "1", name: "Page", token: "EAA-secret" } };

  it("round-trips, and the sealed value doesn't contain the token", () => {
    const sealed = seal(accounts);
    expect(sealed).not.toContain("EAA-secret");
    expect(unseal(sealed)).toEqual(accounts);
  });

  it("treats tampered or garbage cookies as no accounts", () => {
    const sealed = seal(accounts);
    const flipped = sealed.slice(0, 20) + (sealed[20] === "A" ? "B" : "A") + sealed.slice(21);
    expect(unseal(flipped)).toEqual({});
    expect(unseal("not-a-cookie")).toEqual({});
    expect(unseal(undefined)).toEqual({});
  });

  it("reads the cookie from a request and clears it when empty", () => {
    const set = accountsCookie(accounts);
    const value = set.split(";")[0];
    expect(set).toMatch(/HttpOnly/);
    expect(readAccounts(`a=b; ${value}`)).toEqual(accounts);
    expect(accountsCookie({})).toMatch(/Max-Age=0/);
  });

  it("keeps a visitor who only linked TikTok", () => {
    const tiktok = { openId: "1", name: "T", token: "t", refresh: "r", expiresAt: 1 };
    expect(readAccounts(accountsCookie({ tiktok }).split(";")[0])).toEqual({ tiktok });
  });

  it("never exposes tokens to the browser", () => {
    expect(JSON.stringify(publicAccounts(accounts))).not.toContain("EAA-secret");
  });
});
