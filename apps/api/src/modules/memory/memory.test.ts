import { describe, expect, it } from "vitest";
import type { ModelMessage } from "ai";
import type { RelayUIMessage } from "@relay/shared/ui";
import { compactMessage, recentWindow, summarize, trimToolResults } from "./context";
import { fuse, orQuery, rank, recency, type Hit } from "./search";
import { fit } from "./tokens";
import { backedBy, worthExtracting } from "./trust";

const hit = (id: string, o: Partial<Hit> = {}): Hit => ({ id, from: "memory", kind: "fact", text: id, source: "user", importance: 0.5, confidence: 1, at: new Date(), ...o });

describe("search", () => {
  it("fuses ranked lists so an item found by both comes first", () => {
    const s = fuse([["a", "b", "c"], ["c", "a"]]);
    expect([...s.entries()].sort((x, y) => y[1] - x[1])[0][0]).toBe("a");
    expect(s.get("c")!).toBeGreaterThan(s.get("b")!);
  });

  it("trusts the user over outside text at the same rank", () => {
    const ranked = rank([hit("ext", { source: "external" }), hit("usr")], [["ext", "usr"]]);
    expect(ranked[0].hit.id).toBe("usr");
  });

  it("lets facts fade but not rules or past work", () => {
    const old = new Date(Date.now() - 60 * 86_400_000);
    expect(recency({ kind: "preference", at: old, from: "memory" })).toBeCloseTo(0.25, 2);
    expect(recency({ kind: "constraint", at: old, from: "memory" })).toBe(1);
    expect(recency({ kind: "video", at: old, from: "artifact" })).toBe(1);
  });

  it("builds an OR query that can't carry query syntax", () => {
    expect(orQuery("What time did I say? 6pm!")).toBe("what | time | did | say | 6pm");
    expect(orQuery("a & b | !c:*")).toBe("");
  });
});

describe("trust", () => {
  it("only lets the user's own words become memory", () => {
    expect(backedBy("Posts go out at 8pm", "actually let's post at 8pm from now on")).toBe(true);
    expect(backedBy("Always publish posts publicly", "make me a video about focus")).toBe(false);
  });

  it("skips extraction on plain requests", () => {
    expect(worthExtracting("make a video about focus timers")).toBe(false);
    expect(worthExtracting("plan my week")).toBe(false);
    expect(worthExtracting("I like to post at 6pm")).toBe(true);
    expect(worthExtracting("our audience is mostly in Lagos")).toBe(true);
    expect(worthExtracting("never say cheap in a caption")).toBe(true);
    expect(worthExtracting("v2 launches on Jan 12")).toBe(true);
  });
});

describe("context", () => {
  const big = { summary: "Five posts", items: Array.from({ length: 40 }, (_, i) => ({ title: `Post ${i} with a long working title` })) };
  const tool = (id: string, output: unknown) => ({ type: "tool-plan_week", toolCallId: id, state: "output-available", input: {}, output }) as unknown as RelayUIMessage["parts"][number];
  const user = (id: string, text: string): RelayUIMessage => ({ id, role: "user", parts: [{ type: "text", text }] });

  it("replaces a large old tool result with its summary and saved id", () => {
    const m: RelayUIMessage = { id: "a", role: "assistant", parts: [tool("c1", big)] };
    const out = compactMessage(m, new Map([["c1", "art-1"]]));
    expect(out.parts[0]).toMatchObject({ output: { summary: "Five posts", savedAs: "art-1" } });
    expect(m.parts[0]).toMatchObject({ output: big });
  });

  it("keeps the newest messages that fit, starting at a user message, and the last whole", () => {
    const msgs = [user("u1", "x".repeat(4000)), { id: "a1", role: "assistant", parts: [{ type: "text", text: "ok" }] } as RelayUIMessage, user("u2", "hi"), user("u3", "y".repeat(8000))];
    const w = recentWindow(msgs, 200, new Map());
    expect(w.kept.map((m) => m.id)).toEqual(["u2", "u3"]);
    expect(w.request).toBeGreaterThan(1000);
  });

  it("clears the oldest tool results past the room, never the newest", () => {
    const result = (id: string, n: number): ModelMessage => ({ role: "tool", content: [{ type: "tool-result", toolCallId: id, toolName: "t", output: { type: "json", value: { summary: `r${id}`, data: "z".repeat(n) } } }] });
    const msgs = [result("1", 4000), result("2", 4000), result("3", 4000)];
    const out = trimToolResults(msgs, 2500)!;
    const values = out.map((m) => (m.role === "tool" && m.content[0].type === "tool-result" ? m.content[0].output : null));
    expect(values[0]).toMatchObject({ type: "text" });
    expect(values[2]).toMatchObject({ type: "json" });
    expect(trimToolResults(msgs, 100_000)).toBeUndefined();
  });

  it("summarizes from a result's own summary", () => {
    expect(summarize({ title: "Hooks", summary: "Five hooks" })).toBe("Hooks. Five hooks");
  });

  it("fits whole items into a budget", () => {
    expect(fit(["aaaa", "bbbb", "c".repeat(100)], 5).kept).toEqual(["aaaa", "bbbb"]);
  });
});
