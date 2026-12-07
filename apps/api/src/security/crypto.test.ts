import { describe, expect, it } from "vitest";

// config/env reads the environment when first imported, so set it before the dynamic import below.
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret-123";

describe("crypto", async () => {
  const { decrypt, encrypt, hashPassword, hashToken, newSessionToken, verifyPassword } = await import("./crypto");

  it("encrypts tokens: round-trips, and the stored value doesn't contain the token", () => {
    const sealed = encrypt("EAA-secret-token");
    expect(sealed).not.toContain("EAA-secret");
    expect(encrypt("EAA-secret-token")).not.toBe(sealed); // a fresh IV every time
    expect(decrypt(sealed)).toBe("EAA-secret-token");
  });

  it("refuses a tampered token", () => {
    const sealed = encrypt("EAA-secret-token");
    const flipped = sealed.slice(0, 20) + (sealed[20] === "A" ? "B" : "A") + sealed.slice(21);
    expect(() => decrypt(flipped)).toThrow();
  });

  it("hashes passwords with a random salt and checks them", async () => {
    const a = await hashPassword("correct horse");
    expect(a).not.toContain("correct");
    expect(await hashPassword("correct horse")).not.toBe(a);
    expect(await verifyPassword("correct horse", a)).toBe(true);
    expect(await verifyPassword("wrong horse", a)).toBe(false);
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });

  it("keeps only the hash of a session token", () => {
    const { token, hash } = newSessionToken();
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(hash).toBe(hashToken(token));
    expect(hash).not.toContain(token);
  });
});
