import { generateId } from "ai";
import type { RelayUIMessage } from "@relay/shared/ui";
import { logger } from "@/config/logger";
import { ThreadRepository } from "@/modules/threads/repository";

/**
 * Tells the user something that happened while they were away, as a message from Relay in the
 * chat it concerns (the chat where they approved a post). Without a chat, it starts a new one.
 */
export async function tellUser(o: { projectId: string; threadId?: string | null; title: string; text: string }, threads = new ThreadRepository()) {
  const threadId = o.threadId ?? (await threads.create(o.projectId, { title: o.title, startedBy: "agent" })).id;
  const m: RelayUIMessage = { id: generateId(), role: "assistant", parts: [{ type: "text", text: o.text }] };
  await threads.saveMessage(threadId, m);
  await threads.touch(threadId);
  logger.info("Told the user", { threadId, title: o.title });
  return threadId;
}
