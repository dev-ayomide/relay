import type { Chat, Project } from "@/lib/types";
import { BASE_NODES } from "@/lib/client/rebuild";
import { newId } from "./ids";

/** An empty project with one empty chat, kept in memory only (tests and the offline demo). */
export function blankProject(p: { name: string; url: string }): Project {
  const chat: Chat = { id: newId("chat"), title: "New chat", createdAt: Date.now(), messages: [], nodes: BASE_NODES, focus: null, busy: false, ui: [] };
  return { id: newId("proj"), name: p.name, url: p.url, tagline: "", color: "#5B5BF6", connected: [], chats: [chat], activeChat: chat.id };
}
