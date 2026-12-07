import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { body, bodyOf, errorHandler } from "@/middlewares";

let server: Server;
let url: string;

beforeAll(async () => {
  const app = express();
  app.post("/t", body(z.object({ url: z.string().trim() }), { maxBytes: 64, invalid: "Bad input." }), (_req, res) => void res.json(bodyOf(res)));
  app.use(errorHandler);
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/t`;
});
afterAll(() => void server.close());

const send = async (payload: BodyInit) => {
  const res = await fetch(url, { method: "POST", body: payload, duplex: "half" } as RequestInit);
  return { status: res.status, json: await res.json() };
};

describe("body()", () => {
  it("parses a small body and passes on the schema's output", async () => {
    expect(await send(JSON.stringify({ url: " tempo.so " }))).toEqual({ status: 200, json: { url: "tempo.so" } });
  });

  it("enforces the cap on bytes actually read, even without Content-Length", async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ url: "x".repeat(200) }));
    const chunked = new ReadableStream({ start: (c) => (c.enqueue(bytes), c.close()) });
    expect(await send(chunked)).toMatchObject({ status: 400, json: { error: { message: expect.stringMatching(/too large/) } } });
  });

  it("rejects a declared length over the cap", async () => {
    expect(await send("x".repeat(200))).toMatchObject({ status: 400, json: { error: { message: expect.stringMatching(/too large/) } } });
  });

  it("turns bad JSON and schema mismatches into the caller's message", async () => {
    for (const bad of ["{nope", '{"url":1}', ""]) {
      expect(await send(bad)).toEqual({ status: 400, json: { error: { code: "bad_request", message: "Bad input.", retryable: false } } });
    }
  });
});
