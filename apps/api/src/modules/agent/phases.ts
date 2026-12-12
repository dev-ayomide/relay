import type { RunKind } from "@/modules/memory/budget";

/** The tools by what they're for, as in the architecture's toolbox. */
export const GROUPS = {
  understand: ["research", "read_source", "get_performance"],
  create: ["write_brief", "draft_content", "find_assets", "make_media", "review_content"],
  // Planning a week usually starts with research, so it comes along.
  distribute: ["plan_calendar", "publish", "reply", "send_reply", "research"],
  // Acting on its own later: a proposal for the inbox, a reminder, an account or topic to watch.
  later: ["suggest", "follow_up", "watch"],
} as const;
export type Group = keyof typeof GROUPS;
export type ToolName = (typeof GROUPS)[Group][number] | (typeof ALWAYS)[number];

/** Memory and account linking can come up in any request. */
const ALWAYS = ["recall", "remember", "forget", "request_connection"] as const;

const ALL = Object.keys(GROUPS) as Group[];

/**
 * Words that point at each group. Matching is deliberately loose: a group that's shown but not
 * needed costs a few hundred tokens, a missing one makes the agent say it can't help.
 */
const SIGNS: Record<Group, RegExp> = {
  understand:
    /\b(research|trend\w*|competitor\w*|niche|what'?s working|working for|study|look (up|into|at)|analy[sz]\w*|perform\w*|numbers|stats|insights?|views|engagement|how (are|is|did|were)|doing|results?|read|article|changelog|docs|release notes|link|website|site|pdf)\b|https?:\/\/|www\.|sourceUrl:/i,
  create:
    /\b(write|rewrite|draft\w*|hooks?|captions?|scripts?|carousels?|slides?|images?|pictures?|photos?|videos?|reels?|make|create|design|review|critique|feedback|check (this|my|it)|ideas?|angles?|thread|brief)\b|asset: |videoUrl: |fileId: /i,
  distribute:
    /\b(publish\w*|post(ing)? (it|this|that|them|to|on|now|the)|schedul\w*|(my|the|our|content|posting) calendar|plan\w*|week(ly)? plan|this week|next week|repl(y|ies)|comments?|answer|respond)\b/i,
  later:
    /\b(watch\w*|keep (an )?eye|track\w*|monitor\w*|remind\w*|follow[- ]?ups?|check (again|back|in on)|come back|again (on|in|next)|later|in (a|two|\d+) (days?|weeks?)|suggest\w*|inbox|competitors?)\b/i,
};

/** The groups a chat message asks for; every group when it names none ("yes", "do it"). */
export function groupsFor(text: string): Group[] {
  const found = ALL.filter((g) => SIGNS[g].test(text));
  return found.length ? found : ALL;
}

export type ToolPick = { kind: RunKind; groups: Group[]; tools: ToolName[] };

/**
 * The tools one run shows the model (`activeTools`). A chat run gets the groups its latest message
 * points at; a run that resumes after an approval or a browser tool keeps them all, since it carries
 * on whatever was under way. Wake-ups measure and plan; content runs make. Without a brand profile,
 * read_source stays so the agent can build one first.
 */
export function pickTools(kind: RunKind, o: { latest?: string; resuming?: boolean; hasProfile: boolean }): ToolPick {
  const groups: Group[] = kind === "wake" ? ["understand"] : kind === "content" ? ["create"] : o.resuming || !o.latest ? ALL : groupsFor(o.latest);
  const tools = new Set<ToolName>(groups.flatMap((g) => GROUPS[g]));
  if (kind === "wake") tools.add("plan_calendar");
  if (kind === "content") tools.add("read_source");
  if (!o.hasProfile) tools.add("read_source");
  // Nobody is there to link an account during a background run.
  for (const t of ALWAYS) if (kind === "chat" || t !== "request_connection") tools.add(t);
  return { kind, groups, tools: [...tools] };
}
