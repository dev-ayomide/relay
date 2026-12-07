import { describe, expect, it } from "vitest";
import { blankProject } from "@/lib/runtime/blank";
import { fromWorkspaceFile, toWorkspaceFile } from "./workspace-file";

describe("workspace file", () => {
  const p = blankProject({ name: "Tempo", url: "tempo.so" });

  it("round-trips the workspace", () => {
    const back = fromWorkspaceFile(toWorkspaceFile([p], p.id));
    expect(back.activeProject).toBe(p.id);
    expect(back.projects[0]).toMatchObject({ id: p.id, name: "Tempo", url: "tempo.so" });
  });

  it("falls back to the first project when the active one is missing", () => {
    const text = toWorkspaceFile([p], "gone");
    expect(fromWorkspaceFile(text).activeProject).toBe(p.id);
  });

  it("refuses non-JSON, foreign JSON and other versions with a readable reason", () => {
    expect(() => fromWorkspaceFile("nope")).toThrow(/not JSON/);
    expect(() => fromWorkspaceFile('{"hello":1}')).toThrow(/isn't a Relay workspace/);
    const other = JSON.parse(toWorkspaceFile([p], p.id));
    expect(() => fromWorkspaceFile(JSON.stringify({ ...other, version: 9 }))).toThrow(/different version.*v9/);
  });
});
