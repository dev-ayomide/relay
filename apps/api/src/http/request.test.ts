import type { AddressInfo } from "node:net";
import express from "express";
import { expect, it } from "vitest";
import { signalOf } from "./request";

/** Start a response, let the client either leave or stay, and report whether the run was aborted. */
async function abortedWhen(clientLeaves: boolean) {
  const app = express();
  const aborted = new Promise<boolean>((resolve) => {
    app.get("/", (_req, res) => {
      const signal = signalOf(res);
      res.once("close", () => resolve(signal.aborted));
      res.write("data: 1\n\n");
      if (!clientLeaves) res.end();
    });
  });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const ctrl = new AbortController();
  const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { signal: ctrl.signal });
  if (clientLeaves) ctrl.abort();
  else await res.text();
  const result = await aborted;
  server.close();
  return result;
}

it("aborts the run when the visitor leaves mid-stream (Stop, closed tab)", async () => expect(await abortedWhen(true)).toBe(true));
it("doesn't abort when the response finished normally", async () => expect(await abortedWhen(false)).toBe(false));
