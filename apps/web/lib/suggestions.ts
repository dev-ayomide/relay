import type { ActionKind, Chat } from "@/lib/types";

/** A next step to offer, with the kind of action it starts (which decides its icon). */
export type Suggestion = { text: string; action: ActionKind };

/** The four starters on a fresh chat. */
export const STARTERS: Suggestion[] = [
  { action: "scout", text: "What's working in my niche right now?" },
  { action: "plan", text: "Plan my content for next week" },
  { action: "create", text: "Make a video about our best feature" },
  { action: "captions", text: "Write 5 hooks for TikTok" },
];

/** Follow-ups that make sense after what this chat has done so far. */
export function suggestionsFor(chat: Chat): Suggestion[] {
  const did = new Set(chat.nodes.filter((n) => n.kind === "action").map((n) => n.action));
  if (!did.size) return STARTERS;
  const out: Suggestion[] = [];
  const add = (action: ActionKind, text: string) => out.push({ action, text });
  if (did.has("scout") && !did.has("create")) add("create", "Make a video from the top idea");
  if (did.has("scout") && !did.has("plan")) add("plan", "Plan a week around these patterns");
  if (did.has("plan") && !did.has("create")) add("create", "Make Monday's video");
  if (did.has("plan") && !did.has("captions")) add("captions", "Write captions for this week");
  if (did.has("create") && !did.has("publish")) add("publish", "Post it");
  if (did.has("publish") || did.has("create")) add("report", "How are my posts doing?");
  if (!did.has("captions")) add("captions", "Write 5 hooks for TikTok");
  if (!did.has("scout")) add("scout", "What are competitors posting?");
  return out.slice(0, 4);
}
