import { expect, it } from "vitest";
import { RunHub, type Chunk } from "./hub";

function source() {
  let ctrl!: ReadableStreamDefaultController<Chunk>;
  const stream = new ReadableStream<Chunk>({ start: (c) => void (ctrl = c) });
  return { stream, push: (c: Chunk) => ctrl.enqueue(c), end: () => ctrl.close() };
}

it("keeps a run going without listeners, and replays it to one that joins late", async () => {
  const hub = new RunHub();
  const s = source();
  const run = hub.start({ id: "r1", threadId: "t1", workspaceId: "w1", base: null, controller: new AbortController(), stream: s.stream });
  const early: (Chunk | null)[] = [];
  const leave = hub.subscribe(run, (c) => early.push(c));
  s.push({ type: "start", messageId: "m1" });
  await new Promise((r) => setTimeout(r, 0));
  leave(); // the tab closes
  s.push({ type: "text-start", id: "x" });
  s.end();
  await run.finished;

  const late: (Chunk | null)[] = [];
  hub.subscribe(run, (c) => late.push(c));
  expect(early).toEqual([{ type: "start", messageId: "m1" }]);
  expect(late).toEqual([{ type: "start", messageId: "m1" }, { type: "text-start", id: "x" }, null]);
  expect(hub.activeIn("t1")).toBeUndefined();
});

it("only hands a run to its own workspace", () => {
  const hub = new RunHub();
  const run = hub.start({ id: "r2", threadId: "t2", workspaceId: "w1", base: null, controller: new AbortController(), stream: source().stream });
  expect(hub.get("r2", "w1")).toBe(run);
  expect(hub.get("r2", "w2")).toBeUndefined();
  expect(hub.activeIn("t2")).toBe(run);
});

it("lets only one request start a run in a thread at a time", () => {
  const hub = new RunHub();
  const release = hub.claim("t1");
  expect(() => hub.claim("t1")).toThrow(/still working/);
  expect(() => hub.claim("t2")).not.toThrow();
  release();
  const s = source();
  hub.start({ id: "r1", threadId: "t1", workspaceId: "w1", base: null, controller: new AbortController(), stream: s.stream });
  expect(() => hub.claim("t1")).toThrow(/still working/);
});

it("keeps its own copy of the message a run continues, for browsers that join late", () => {
  const hub = new RunHub();
  const base = { id: "m1", role: "assistant" as const, parts: [{ type: "text" as const, text: "Brief's ready." }] };
  const run = hub.start({ id: "r2", threadId: "t2", workspaceId: "w1", base, controller: new AbortController(), stream: source().stream });
  base.parts.push({ type: "text", text: "added while streaming" });
  expect(run.header.base?.parts).toHaveLength(1);
});
