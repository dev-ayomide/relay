import { describe, expect, it } from "vitest";
import { z } from "zod";
import { RelayError } from "./errors";
import { readJson } from "./http";

const schema = z.object({ url: z.string() });
const opts = { maxBytes: 64, invalid: "Bad input." };

/** A request whose body arrives in chunks with no Content-Length, like a chunked upload. */
function chunked(text: string) {
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += 16) c.enqueue(bytes.slice(i, i + 16));
      c.close();
    },
  });
  return new Request("http://x/api/site", { method: "POST", body, duplex: "half" } as RequestInit);
}

describe("readJson", () => {
  it("parses and validates a small body", async () => {
    const req = new Request("http://x/api/site", { method: "POST", body: JSON.stringify({ url: "tempo.so" }) });
    await expect(readJson(req, schema, opts)).resolves.toEqual({ url: "tempo.so" });
  });

  it("enforces the cap on bytes actually read, even without Content-Length", async () => {
    await expect(readJson(chunked(JSON.stringify({ url: "x".repeat(200) })), schema, opts)).rejects.toThrow(/too large/);
  });

  it("rejects a declared length over the cap before reading", async () => {
    const req = new Request("http://x/api/site", { method: "POST", body: "{}", headers: { "content-length": "999" } });
    await expect(readJson(req, schema, opts)).rejects.toThrow(/too large/);
  });

  it("turns bad JSON and schema mismatches into the caller's message", async () => {
    const warn = console.warn;
    console.warn = () => {};
    await expect(readJson(new Request("http://x", { method: "POST", body: "{nope" }), schema, opts)).rejects.toThrow("Bad input.");
    await expect(readJson(new Request("http://x", { method: "POST", body: '{"url":1}' }), schema, opts)).rejects.toBeInstanceOf(RelayError);
    console.warn = warn;
  });
});
