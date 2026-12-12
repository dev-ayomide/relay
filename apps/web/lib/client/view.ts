import { BROWSER_TOOL_NAMES, type BrowserToolName } from "@relay/shared/browser-tools";
import type { Asset, Brief, BrandProfile, MediaSet, NodePart, RenderedVideo, Review } from "@relay/shared/schemas";
import type { DraftOutput, ReadSourceOutput, RecallOutput, RelayPart, RelayUIMessage, SourceStatus } from "@relay/shared/ui";
import type { Msg, ToolCall } from "@/lib/types";
import type { InsightsOutput } from "@relay/shared/insights";
import type { ReplyOutput } from "@relay/shared/replies";

/**
 * Pure projection of one assistant message (as the AI SDK streams it) into what Relay draws:
 * chat messages, tool rows, result cards and canvas nodes. Called on every chunk, so ids are
 * derived from the message id and part index and stay stable while the message grows.
 */

export type BrowserCall = { toolCallId: string; name: BrowserToolName; input: unknown };

export type View = {
  msgs: Msg[];
  nodes: NodePart[];
  /** Browser tools the model called that still need an answer. */
  browserCalls: BrowserCall[];
  /** Posts waiting for the user's yes or no (approval ids). */
  approvals: { approvalId: string; toolCallId: string }[];
  /** Set when read_site finished: the project's new brand profile. */
  profile?: BrandProfile;
  /** Finished server tools, so the caller can file their results (calendar, copy library, research). */
  outputs: ToolOutput[];
  /** What the agent is doing right now, for the status line and the trace. */
  activity: string | null;
  hasText: boolean;
};

/** When each tool call started and ended, kept by the caller across chunks (parts carry no times). */
export type Clock = Map<string, { start: number; end?: number }>;

export type ServerTool = "read_source" | "read_site" | "research" | "scout_niche" | "plan_calendar" | "plan_week" | "write_brief" | "draft_content" | "write_copy" | "find_assets" | "make_media" | "make_video" | "review_content" | "critique_video" | "get_performance" | "get_insights" | "reply" | "recall" | "remember" | "forget" | "suggest" | "follow_up" | "watch";
export type ToolOutput = { toolCallId: string; name: ServerTool | "publish"; output: unknown };
type ToolPart = Extract<RelayPart, { toolCallId: string }>;

const isBrowserTool = (n: string): n is BrowserToolName => (BROWSER_TOOL_NAMES as string[]).includes(n);

const ROW: Record<ServerTool, { via: ToolCall["via"]; action: NodePart["action"]; label: (input: Record<string, unknown>) => string }> = {
  read_source: {
    via: "site",
    action: "read",
    label: (i) => (i.site ? `Reading ${String(i.url ?? "your site")}` : i.name ? `Reading ${short(String(i.name), 40)}` : i.url ? `Reading ${short(String(i.url).replace(/^https?:\/\/(www\.)?/, ""), 40)}` : "Reading your text"),
  },
  read_site: { via: "site", action: "read", label: (i) => `Reading ${String(i.url ?? "the site")}` },
  get_performance: { via: "analytics", action: "report", label: (i) => (i.handle ? `Reading ${String(i.handle).startsWith("@") ? "" : "@"}${String(i.handle)} and your accounts` : "Reading your accounts") },
  get_insights: { via: "analytics", action: "report", label: (i) => (i.handle ? `Reading ${String(i.handle).startsWith("@") ? "" : "@"}${String(i.handle)} and your accounts` : "Reading your accounts") },
  reply: { via: "core", action: "answer", label: (i) => (Array.isArray(i.platforms) && i.platforms.length === 1 ? `Reading ${String(i.platforms[0])} comments` : "Reading your comments") },
  make_media: {
    via: "core",
    action: "create",
    label: (i) => (i.format === "carousel" ? "Making the carousel" : i.format === "image" ? "Making the image" : i.format === "video" ? `Making a ${Number(i.seconds ?? 14)}s video` : "Making the media"),
  },
  find_assets: { via: "core", action: "read", label: (i) => (i.query ? `Finding pictures of “${short(String(i.query), 40)}”` : "Finding your pictures") },
  make_video: { via: "core", action: "create", label: (i) => `Making a ${Number(i.seconds ?? 5)}s video` },
  review_content: {
    via: "core",
    action: "critique",
    label: (i) =>
      i.draft ? "Reviewing the draft" : i.text ? "Reviewing your post" : String(i.jobId ?? "").startsWith("ms_") ? "Reviewing the slides" : i.subject ? `Reviewing the video (tracking “${String(i.subject)}”)` : "Reviewing the video",
  },
  critique_video: { via: "core", action: "critique", label: (i) => (i.subject ? `Reviewing the video (tracking “${String(i.subject)}”)` : "Reviewing the video") },
  research: {
    via: "scraper",
    action: "scout",
    label: (i) => {
      const q = short(String(i.query ?? ""), 40);
      return i.about === "account" ? `Studying ${q.startsWith("@") ? q : `@${q}`}` : i.about === "post" ? "Studying a post" : q ? `Researching “${q}”` : "Researching";
    },
  },
  scout_niche: {
    via: "scraper",
    action: "scout",
    label: (i) => {
      const tags = Array.isArray(i.hashtags) ? (i.hashtags as string[]) : [];
      if (!tags.length) return "Scanning the niche";
      return `Scanning #${tags.slice(0, 2).join(" #")}${tags.length > 2 ? ` +${tags.length - 2}` : ""}`;
    },
  },
  plan_calendar: {
    via: "core",
    action: "plan",
    label: (i) => {
      const t = (i.target ?? {}) as { day?: string };
      const p = (i.post ?? {}) as { day?: string; title?: string };
      if (i.action === "add") return p.title ? `Adding “${short(String(p.title), 36)}”` : "Adding a post";
      if (i.action === "change") return t.day ? `Changing ${t.day}'s post` : "Changing a post";
      if (i.action === "remove") return t.day ? `Removing ${t.day}'s post` : "Removing a post";
      return `Planning ${Number(i.posts ?? 7)} posts`;
    },
  },
  plan_week: { via: "core", action: "plan", label: (i) => `Planning ${Number(i.posts ?? 7)} posts` },
  write_brief: { via: "core", action: "brief", label: (i) => (i.topic ? `Briefing “${short(String(i.topic), 40)}”` : "Writing a brief") },
  draft_content: { via: "core", action: "captions", label: (i) => (i.topic ? `Drafting “${short(String(i.topic), 40)}”` : "Drafting three angles") },
  write_copy: { via: "core", action: "captions", label: (i) => `Writing ${Number(i.count ?? 5)} ${String(i.kind ?? "hooks")}` },
  recall: { via: "core", action: "memory", label: (i) => (i.id ? "Opening saved work" : i.query ? `Searching memory for “${short(String(i.query), 40)}”` : "Searching past work") },
  remember: {
    via: "core",
    action: "memory",
    label: (i) => {
      const facts = Array.isArray(i.facts) ? (i.facts as { text?: string }[]) : [];
      return facts.length === 1 ? `Remembering “${short(String(facts[0].text ?? ""), 48)}”` : `Remembering ${facts.length || ""} things`.replace("  ", " ");
    },
  },
  forget: { via: "core", action: "memory", label: () => "Forgetting a memory" },
  suggest: { via: "core", action: "later", label: (i) => (i.title ? `Suggesting “${short(String(i.title), 40)}”` : "Putting a suggestion in your inbox") },
  follow_up: {
    via: "core",
    action: "later",
    label: (i) => (i.action === "list" ? "Looking at follow-ups" : i.action === "cancel" ? "Cancelling a follow-up" : i.note ? `Following up: “${short(String(i.note), 40)}”` : "Setting a follow-up"),
  },
  watch: {
    via: "scraper",
    action: "later",
    label: (i) => {
      const v = i.value ? (i.kind === "account" ? `@${String(i.value).replace(/^@/, "")}` : `“${short(String(i.value), 30)}”`) : "";
      return i.action === "list" ? "Looking at what's watched" : i.action === "stop" ? `Stop watching ${v}` : `Watching ${v}`;
    },
  },
};

/** Tool errors arrive as `String(error)` ("RelayError: …"); show only the message. */
const errorMessage = (text: string) => text.replace(/^[A-Za-z]*Error:\s*/, "");

const short = (s: string, n = 64) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

function args(input: unknown): Record<string, string | number> {
  if (!input || typeof input !== "object") return {};
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(input).slice(0, 3)) {
    if (v === undefined || v === null) continue;
    out[k] = typeof v === "number" ? v : short(Array.isArray(v) ? v.join(", ") : String(v), 40);
  }
  return out;
}

function row(p: ToolPart, name: ServerTool, clock: Clock, now: number): ToolCall {
  const meta = ROW[name];
  const input = (p.input ?? {}) as Record<string, unknown>;
  const t = clock.get(p.toolCallId) ?? { start: now };
  const status: ToolCall["status"] = p.state === "output-available" ? "done" : p.state === "output-error" ? "error" : "running";
  const output = p.state === "output-available" ? (p.output as { summary?: string } | undefined) : undefined;
  return {
    id: p.toolCallId,
    via: meta.via,
    fn: name,
    title: meta.label(input),
    args: args(input),
    result: status === "error" ? short(p.state === "output-error" ? errorMessage(p.errorText) : "Failed", 80) : output?.summary ? short(output.summary) : undefined,
    status,
    startedAt: t.start,
    endedAt: t.end,
    node: `${meta.action}-${p.toolCallId}`,
  };
}

/** Which tool made each type of saved work, so recalled work is drawn with the same card. */
const MADE_BY: Record<string, ServerTool> = { copy: "write_copy", brief: "write_brief", draft: "draft_content", plan: "plan_calendar", video: "make_media", carousel: "make_media", image: "make_media", review: "review_content", insights: "get_performance", research: "research", profile: "read_site", source: "read_source", replies: "reply" };

/** The card a finished server tool shows under its row, if any. */
function card(p: ToolPart, name: ServerTool, id: string): Msg | null {
  if (p.state !== "output-available") return null;
  if (name === "recall") {
    const detail = (p.output as RecallOutput).detail;
    const maker = detail && MADE_BY[detail.type];
    if (!maker || !detail.body || typeof detail.body !== "object") return null;
    return cardFor(maker, detail.body, id);
  }
  return cardFor(name, p.output, id);
}

function cardFor(name: ServerTool, output: unknown, id: string): Msg | null {
  const p = { output };
  switch (name) {
    case "research":
    case "scout_niche": {
      const o = p.output as { posts: Extract<Msg, { kind: "niche" }>["posts"]; patterns: Extract<Msg, { kind: "niche" }>["patterns"]; sources?: SourceStatus[] };
      return { kind: "niche", id, posts: o.posts, patterns: o.patterns, ...(o.sources ? { sources: o.sources } : {}) };
    }
    case "plan_calendar":
    case "plan_week":
      return { kind: "plan", id, items: (p.output as { items: Extract<Msg, { kind: "plan" }>["items"] }).items };
    case "write_copy": {
      const o = p.output as { title: string; items: string[] };
      if (!Array.isArray(o.items)) return null;
      return { kind: "list", id, title: o.title, items: o.items, library: true };
    }
    case "write_brief":
      return { kind: "brief", id, brief: (p.output as { brief: Brief }).brief };
    case "draft_content": {
      const o = p.output as DraftOutput;
      if (!Array.isArray(o.angles) || !o.angles.length) return null;
      return { kind: "drafts", id, draft: o };
    }
    case "make_media": {
      const o = p.output as { kind?: string };
      if (o.kind === "carousel" || o.kind === "image") return { kind: "media", id, set: p.output as MediaSet };
      return { kind: "render", id, video: p.output as RenderedVideo };
    }
    case "find_assets": {
      const o = p.output as { assets?: Asset[]; note?: string };
      if (!Array.isArray(o.assets)) return null;
      return { kind: "assets", id, assets: o.assets, ...(o.note ? { note: o.note } : {}) };
    }
    case "make_video":
      return { kind: "render", id, video: p.output as RenderedVideo };
    case "review_content":
    case "critique_video":
      return { kind: "review", id, review: p.output as Review };
    case "get_performance":
    case "get_insights":
      return { kind: "insights", id, insights: p.output as InsightsOutput };
    case "reply": {
      const o = p.output as ReplyOutput;
      if (!Array.isArray(o.drafts)) return null;
      return { kind: "replies", id, replies: o };
    }
    case "read_source": {
      const o = p.output as ReadSourceOutput;
      if (o.kind === "source") return { kind: "source", id, source: o.source };
      return cardFor("read_site", o, id);
    }
    case "read_site": {
      const b = (p.output as { profile: BrandProfile }).profile;
      return {
        kind: "list",
        id,
        title: `What I learned about ${b.name}`,
        items: [b.tagline, `For ${b.audience.join(", ")}`, `Voice: ${b.tone.join(", ")}`, `Pillars: ${b.pillars.join(" · ")}`, b.hashtags.map((h) => `#${h}`).join(" ")],
      };
    }
    default:
      return null;
  }
}

export function project(m: RelayUIMessage, clock: Clock, now = Date.now()): View {
  const view: View = { msgs: [], nodes: [], browserCalls: [], approvals: [], outputs: [], activity: null, hasText: false };
  let group: Extract<Msg, { kind: "tools" }> | null = null;

  m.parts.forEach((part, i) => {
    const id = `${m.id}-${i}`;

    if (part.type === "text") {
      if (!part.text.trim()) return;
      group = null;
      view.hasText = true;
      view.msgs.push({ kind: "text", id, text: part.text });
      if (part.state === "streaming") view.activity = "Writing the reply";
      return;
    }

    if (part.type === "data-node") {
      view.nodes.push(part.data);
      return;
    }

    if (!("toolCallId" in part) || !part.type.startsWith("tool-")) return;
    const name = part.type.slice("tool-".length);

    // Track timing for the rows: first sight starts the clock, a terminal state stops it.
    const t = clock.get(part.toolCallId) ?? { start: now };
    if (!t.end && (part.state === "output-available" || part.state === "output-error")) t.end = now;
    clock.set(part.toolCallId, t);

    if (name === "publish" || name === "send_reply") {
      group = null;
      const card = name === "publish" ? publishCard(part, id) : sendReplyCard(part, id);
      if (card) view.msgs.push(card);
      if (part.state === "approval-requested" && !part.approval.isAutomatic) view.approvals.push({ approvalId: part.approval.id, toolCallId: part.toolCallId });
      if (part.state === "approval-responded" && part.approval.approved) view.activity = name === "publish" ? "Posting" : "Sending replies";
      if (name === "publish" && part.state === "output-available") view.outputs.push({ toolCallId: part.toolCallId, name, output: part.output });
      return;
    }

    if (isBrowserTool(name)) {
      group = null;
      if (part.state === "input-available") view.browserCalls.push({ toolCallId: part.toolCallId, name, input: part.input });
      return;
    }
    if (!(name in ROW)) return;
    const tool = name as ServerTool;

    const r = row(part, tool, clock, now);
    // Wait for the full input before naming the step, so the trace doesn't log a half-formed label.
    if (r.status === "running" && part.state !== "input-streaming") view.activity = r.title;
    if (group) group.calls.push(r);
    else {
      group = { kind: "tools", id, calls: [r] };
      view.msgs.push(group);
    }

    const c = card(part, tool, `${id}-card`);
    if (c) {
      view.msgs.push(c);
      group = null;
    }
    if (part.state === "output-available") view.outputs.push({ toolCallId: part.toolCallId, name: tool, output: part.output });
    if ((tool === "read_site" || tool === "read_source") && part.state === "output-available") {
      const profile = (part.output as { profile?: BrandProfile }).profile;
      if (profile) view.profile = profile;
    }
  });

  return view;
}

/**
 * The card for one publish call. Its state follows the tool part: asking (approval-requested) →
 * posting (approved) → done / failed, or declined (the user said no, or policy refused before asking).
 */
function publishCard(p: ToolPart, id: string): Extract<Msg, { kind: "publish" }> | null {
  const input = p.input as Extract<Msg, { kind: "publish" }>["input"] | undefined;
  if (!input?.platform || p.state === "input-streaming") return null;
  const base = { kind: "publish" as const, id, toolCallId: p.toolCallId, input };
  switch (p.state) {
    case "input-available":
      return { ...base, state: "checking" };
    case "approval-requested":
      return { ...base, state: "asking", approvalId: p.approval.id };
    // The user's own "no" carries a note meant for the model; the card says it in its own words.
    case "approval-responded":
      return p.approval.approved ? { ...base, state: "posting" } : { ...base, state: "declined", byUser: true };
    case "output-denied":
      return p.approval?.isAutomatic ? { ...base, state: "declined", reason: p.approval.reason } : { ...base, state: "declined", byUser: true };
    case "output-available":
      return { ...base, state: "done", result: p.output as Extract<Msg, { kind: "publish" }>["result"] };
    case "output-error":
      return { ...base, state: "failed", reason: errorMessage(p.errorText) };
    default:
      return null;
  }
}

/** The card for one send_reply call: the same states as publish. */
function sendReplyCard(p: ToolPart, id: string): Extract<Msg, { kind: "send_reply" }> | null {
  const input = p.input as Extract<Msg, { kind: "send_reply" }>["input"] | undefined;
  if (!input?.platform || !Array.isArray(input.replies) || p.state === "input-streaming") return null;
  const base = { kind: "send_reply" as const, id, toolCallId: p.toolCallId, input };
  switch (p.state) {
    case "input-available":
      return { ...base, state: "checking" };
    case "approval-requested":
      return { ...base, state: "asking", approvalId: p.approval.id };
    case "approval-responded":
      return p.approval.approved ? { ...base, state: "posting" } : { ...base, state: "declined", byUser: true };
    case "output-denied":
      return p.approval?.isAutomatic ? { ...base, state: "declined", reason: p.approval.reason } : { ...base, state: "declined", byUser: true };
    case "output-available":
      return { ...base, state: "done", result: p.output as Extract<Msg, { kind: "send_reply" }>["result"] };
    case "output-error":
      return { ...base, state: "failed", reason: errorMessage(p.errorText) };
    default:
      return null;
  }
}

export { withApproval, withToolOutput } from "@relay/shared/messages";
