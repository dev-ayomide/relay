import { describe, expect, it } from "vitest";
import type { RelayUIMessage } from "@relay/shared/ui";
import { rebuild } from "./rebuild";

const user = (id: string, text: string): RelayUIMessage => ({ id, role: "user", parts: [{ type: "text", text }] });
const node = (id: string, status: "running" | "done") => ({ type: "data-node" as const, id, data: { id, action: "captions" as const, title: "Write hooks", detail: "…", status } });

describe("rebuild", () => {
  it("draws a saved chat: messages, and one canvas row per request", () => {
    const ui: RelayUIMessage[] = [
      user("u1", "write hooks"),
      { id: "a1", role: "assistant", parts: [node("n1", "done"), { type: "text", text: "Done." }] },
      user("u2", "thanks!\n\n[Attached video \"a.mp4\" (0:10, 1 MB)]"),
      { id: "a2", role: "assistant", parts: [{ type: "text", text: "Any time." }] },
    ];
    const { messages, nodes } = rebuild(ui);
    expect(messages.map((m) => m.kind)).toEqual(["user", "text", "user", "text"]);
    expect(messages[2]).toMatchObject({ kind: "user", text: "thanks!", attachment: { name: "a.mp4", duration: "0:10", size: "1 MB" } });
    expect(nodes.find((n) => n.id === "n1")).toMatchObject({ parent: "agent", status: "done" });
    expect(nodes.find((n) => n.id === "answer-a2")).toMatchObject({ parent: "agent", action: "answer", title: "Thanks!" });
  });

  it("shows a picture the user attached", () => {
    const url = "https://abc.public.blob.vercel-storage.com/assets/desk-Ab1.png";
    const { messages } = rebuild([user("u1", `use this\n\n[Attached picture "desk.png", saved to assets as “Desk” (asset: 1234, imageUrl: ${url})]`)]);
    expect(messages[0]).toMatchObject({ kind: "user", text: "use this", attachment: { name: "desk.png", imageUrl: url } });
  });

  it("shows a file the user attached to read", () => {
    const { messages } = rebuild([user("u1", "what's new?\n\n[Attached file \"notes.md\" (0.1 MB, sourceUrl: https://abc.public.blob.vercel-storage.com/sources/notes-x.md)]")]);
    expect(messages[0]).toMatchObject({ kind: "user", text: "what's new?", attachment: { name: "notes.md", size: "0.1 MB", file: true } });
  });

  it("shows a node left running as stopped, unless its run is still going", () => {
    const ui: RelayUIMessage[] = [user("u1", "go"), { id: "a1", role: "assistant", parts: [node("n1", "running")] }];
    expect(rebuild(ui).nodes.find((n) => n.id === "n1")).toMatchObject({ status: "done", detail: "Stopped" });
    expect(rebuild(ui, "a1").nodes.find((n) => n.id === "n1")).toMatchObject({ status: "running" });
  });
});
