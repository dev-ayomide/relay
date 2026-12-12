import { describe, expect, it } from "vitest";
import type { RelayUIMessage } from "@relay/shared/ui";
import { settledPart } from "./resume";

const msg = (parts: unknown[]) => ({ id: "m1", role: "assistant", parts }) as RelayUIMessage;
const tool = (name: string, state: string, id = name) => ({ type: `tool-${name}`, toolCallId: id, state, input: {} });

describe("settledPart", () => {
  it("keeps finished steps and drops the one that was cut off, with what came after it", () => {
    const m = msg([
      { type: "step-start" },
      { type: "text", text: "On it.", state: "done" },
      tool("write_brief", "output-available"),
      { type: "step-start" },
      tool("draft_content", "input-available"),
      { type: "data-node", id: "n2", data: {} },
    ]);
    expect(settledPart(m)?.parts.map((p) => p.type)).toEqual(["step-start", "text", "tool-write_brief"]);
    expect(settledPart(m)?.id).toBe("m1");
  });

  it("drops half-written text but keeps an answered approval, which still has to run", () => {
    const m = msg([tool("draft_content", "output-available"), tool("publish", "approval-responded"), { type: "text", text: "Post", state: "streaming" }]);
    expect(settledPart(m)?.parts.map((p) => p.type)).toEqual(["tool-draft_content", "tool-publish"]);
  });

  it("returns null when nothing finished", () => {
    expect(settledPart(msg([{ type: "step-start" }, tool("research", "input-streaming")]))).toBeNull();
    expect(settledPart(msg([{ type: "text", text: "Look", state: "streaming" }]))).toBeNull();
  });
});
