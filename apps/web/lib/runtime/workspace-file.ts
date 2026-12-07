import { z } from "zod";
import type { Project } from "@/lib/types";

/**
 * The workspace as a file: everything lives in this browser, so export/import is how it moves to
 * another browser or survives clearing site data. Tokens are never in it (they're in an httpOnly
 * cookie); linked accounts have to be connected again.
 */

const VERSION = 1;

// Checked loosely on purpose: only what the app needs to open a workspace safely. Unknown fields
// pass through, so a file from a slightly newer build still opens.
const chat = z.object({ id: z.string(), title: z.string(), messages: z.array(z.unknown()), nodes: z.array(z.unknown()) }).passthrough();
const project = z.object({ id: z.string(), name: z.string(), url: z.string(), chats: z.array(chat).min(1), activeChat: z.string() }).passthrough();
const file = z.object({ app: z.literal("relay"), version: z.literal(VERSION), exportedAt: z.string(), activeProject: z.string(), projects: z.array(project).min(1) });

export function toWorkspaceFile(projects: Project[], activeProject: string): string {
  return JSON.stringify({ app: "relay", version: VERSION, exportedAt: new Date().toISOString(), activeProject, projects }, null, 2);
}

/** Parse an exported workspace. Throws an Error with a message fit to show the user. */
export function fromWorkspaceFile(text: string): { projects: Project[]; activeProject: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a Relay workspace (it's not JSON).");
  }
  const parsed = file.safeParse(json);
  if (!parsed.success) {
    const v = (json as { version?: unknown })?.version;
    throw new Error(typeof v === "number" && v !== VERSION ? `That workspace was saved by a different version of Relay (v${v}).` : "That file isn't a Relay workspace.");
  }
  const projects = parsed.data.projects as unknown as Project[];
  const active = projects.some((p) => p.id === parsed.data.activeProject) ? parsed.data.activeProject : projects[0].id;
  return { projects, activeProject: active };
}
