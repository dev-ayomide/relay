import { describe, expect, it } from "vitest";
import type { NichePost, NodePart } from "@relay/shared/schemas";
import type { RelayUIMessage } from "@relay/shared/ui";
import { project, withApproval, withToolOutput, type Clock } from "./view";

const post: NichePost = { id: "p1", creator: "@a", platform: "tiktok", views: "1M", viewsN: 1, er: "5%", hook: "Hook", why: ["Tag"], length: "0:20", bg: ["#000", "#fff"], h: 200 };
const node: NodePart = { id: "scout-c1", action: "scout", title: "Scan the niche", detail: "Searching", status: "running", call: "c1" };

/** Build an assistant message from loosely typed parts (the stream's shapes). */
const msg = (parts: unknown[]): RelayUIMessage => ({ id: "m1", role: "assistant", parts: parts as RelayUIMessage["parts"] });

describe("project (stream → view)", () => {
  it("shows real insights as a card under their tool row", () => {
    const output = { summary: "Up 20%", headline: "Up 20%", accounts: [], takeaways: ["t"], next: ["n"], skipped: [] };
    const v = project(msg([{ type: "tool-get_insights", toolCallId: "c9", state: "output-available", input: { handle: "@tempo" }, output }]), new Map(), 1000);
    expect(v.msgs.map((x) => x.kind)).toEqual(["tools", "insights"]);
    const row = v.msgs[0];
    expect(row.kind === "tools" && row.calls[0]).toMatchObject({ fn: "get_insights", title: "Reading @tempo and your accounts", node: "report-c9" });
    expect(v.browserCalls).toEqual([]);
  });

  it("draws drafted replies as a card, and asks before sending them", () => {
    const replies = { summary: "1 of 3", drafts: [{ id: "c1", platform: "instagram", postId: "m", post: "Launch", author: "sam", text: "Offline?", why: "Question", reply: "Yes." }], skipped: { "already answered": 2 }, sources: [{ platform: "instagram", comments: 3 }] };
    const drafted = project(msg([{ type: "tool-reply", toolCallId: "r1", state: "output-available", input: {}, output: replies }]), new Map(), 1000);
    expect(drafted.msgs.map((x) => x.kind)).toEqual(["tools", "replies"]);
    expect(drafted.msgs[0].kind === "tools" && drafted.msgs[0].calls[0]).toMatchObject({ title: "Reading your comments", node: "answer-r1" });

    const input = { platform: "instagram", replies: [{ commentId: "c1", text: "Yes." }] };
    const asking = project(msg([{ type: "tool-send_reply", toolCallId: "s1", input, state: "approval-requested", approval: { id: "ap9" } }]), new Map(), 1000);
    expect(asking.msgs).toEqual([expect.objectContaining({ kind: "send_reply", state: "asking", approvalId: "ap9", input })]);
    expect(asking.approvals).toEqual([{ approvalId: "ap9", toolCallId: "s1" }]);
    const refused = project(msg([{ type: "tool-send_reply", toolCallId: "s1", input, state: "output-denied", approval: { id: "ap9", isAutomatic: true, reason: "Replying on Instagram is turned off on this server." } }]), new Map(), 1000);
    expect(refused.msgs[0]).toMatchObject({ state: "declined", reason: "Replying on Instagram is turned off on this server." });
  });

  it("draws read_source as a source card for a link, and as the brand profile for the site", () => {
    const source = { title: "Changelog", kind: "changelog", summary: "s", facts: [], updates: [], ideas: [], name: "Changelog", readAt: "2026-12-10" };
    const link = project(msg([{ type: "tool-read_source", toolCallId: "c1", state: "output-available", input: { url: "https://tempo.so/changelog" }, output: { kind: "source", summary: "s", source } }]), new Map(), 1000);
    expect(link.msgs.map((x) => x.kind)).toEqual(["tools", "source"]);
    expect(link.msgs[0].kind === "tools" && link.msgs[0].calls[0].title).toBe("Reading tempo.so/changelog");
    expect(link.profile).toBeUndefined();

    const profile = { name: "Tempo", tagline: "t", summary: "s", audience: ["a"], tone: ["t"], pillars: ["p"], hashtags: ["focus"] };
    const site = project(msg([{ type: "tool-read_source", toolCallId: "c2", state: "output-available", input: { url: "tempo.so", site: true }, output: { kind: "site", summary: "s", profile } }]), new Map(), 1000);
    expect(site.msgs.map((x) => x.kind)).toEqual(["tools", "list"]);
    expect(site.profile).toEqual(profile);
  });

  it("turns text, a finished server tool and its canvas node into messages and nodes", () => {
    const m = msg([
      { type: "text", text: "On it.", state: "done" },
      { type: "tool-scout_niche", toolCallId: "c1", state: "output-available", input: { hashtags: ["deepwork"] }, output: { summary: "Confessions win", posts: [post], patterns: [] } },
      { type: "data-node", id: "scout-c1", data: { ...node, status: "done" } },
    ]);
    const v = project(m, new Map(), 1000);

    expect(v.msgs.map((x) => x.kind)).toEqual(["text", "tools", "niche"]);
    const tools = v.msgs[1];
    expect(tools.kind === "tools" && tools.calls[0]).toMatchObject({ fn: "scout_niche", status: "done", title: "Scanning #deepwork", result: "Confessions win", node: "scout-c1" });
    const niche = v.msgs[2];
    expect(niche.kind === "niche" && niche.posts).toEqual([post]);
    expect(v.nodes).toEqual([{ ...node, status: "done" }]);
    expect(v.hasText).toBe(true);
    expect(v.browserCalls).toEqual([]);
  });

  it("draws research with its platforms, and still draws chats saved before research replaced scout_niche", () => {
    const sources = [{ platform: "tiktok" as const, found: 20 }, { platform: "youtube" as const, found: 0, error: "no key" }];
    const v = project(msg([{ type: "tool-research", toolCallId: "r1", state: "output-available", input: { about: "topic", query: "focus apps" }, output: { summary: "Honest numbers win", about: "topic", query: "focus apps", sources, patterns: [], posts: [post], hashtags: [] } }]), new Map(), 1);
    const row = v.msgs[0];
    expect(row.kind === "tools" && row.calls[0]).toMatchObject({ fn: "research", title: "Researching “focus apps”" });
    expect(v.msgs[1]).toMatchObject({ kind: "niche", posts: [post], sources });
    const account = project(msg([{ type: "tool-research", toolCallId: "r2", state: "input-available", input: { about: "account", query: "flowtime" } }]), new Map(), 1);
    expect(account.activity).toBe("Studying @flowtime");
  });

  it("draws a brief and the three angles, and finds a saved draft again through recall", () => {
    const brief = { topic: "focus timers", platform: "tiktok" as const, format: "video" as const, audience: "Developers", promise: "Two protected hours", proof: [], signal: "watch" as const, metric: "3-second hold", target: "above 40%", avoid: [] };
    const angle = { angle: "Confession", idea: "", experiment: false, hook: "I lost every afternoon", parts: [{ text: "x", say: "x" }], caption: "", hashtags: [], claims: [], checks: [{ id: "length" as const, ok: true }], score: 8, fixes: [] };
    const output = { summary: "Picked Confession", brief, angles: [angle, { ...angle, angle: "Other" }, { ...angle, angle: "Try" }], chosen: 0, why: "Clearest hook", rounds: 1 };
    const v = project(
      msg([
        { type: "tool-write_brief", toolCallId: "b1", state: "output-available", input: { topic: "focus timers" }, output: { summary: "Brief", id: "brief:b1", brief } },
        { type: "tool-draft_content", toolCallId: "d1", state: "output-available", input: { brief: "brief:b1" }, output },
      ]),
      new Map(),
      1,
    );
    const rows = v.msgs[0];
    expect(rows.kind === "tools" && rows.calls.map((c) => c.title)).toEqual(["Briefing “focus timers”"]);
    expect(v.msgs.map((m) => m.kind)).toEqual(["tools", "brief", "tools", "drafts"]);
    expect(v.outputs.map((o) => o.name)).toEqual(["write_brief", "draft_content"]);
    const again = project(msg([{ type: "tool-recall", toolCallId: "r1", state: "output-available", input: { id: "a1" }, output: { summary: "", found: [], detail: { id: "a1", type: "draft", title: "", date: "", body: output } } }]), new Map(), 1);
    expect(again.msgs[1]).toMatchObject({ kind: "drafts", draft: { why: "Clearest hook" } });
  });

  it("keeps ids stable as the message grows, so redraws replace rather than append", () => {
    const clock: Clock = new Map();
    const first = project(msg([{ type: "text", text: "Hi", state: "streaming" }]), clock, 1);
    const later = project(msg([{ type: "text", text: "Hi there", state: "done" }, { type: "tool-write_copy", toolCallId: "c2", state: "input-available", input: { kind: "hooks", count: 3 } }]), clock, 2);
    expect(later.msgs[0].id).toBe(first.msgs[0].id);
    expect(first.activity).toBe("Writing the reply");
    expect(later.activity).toBe("Writing 3 hooks");
  });

  it("names no step while a tool's input is still streaming", () => {
    const v = project(msg([{ type: "tool-scout_niche", toolCallId: "c1", state: "input-streaming", input: {} }]), new Map(), 1);
    expect(v.activity).toBeNull();
  });

  it("reports failed tools without the error class prefix", () => {
    const v = project(msg([{ type: "tool-read_site", toolCallId: "c3", state: "output-error", input: { url: "localhost" }, errorText: "RelayError: Use the site's public domain name." }]), new Map(), 1);
    const row = v.msgs[0];
    expect(row.kind === "tools" && row.calls[0]).toMatchObject({ status: "error", result: "Use the site's public domain name." });
  });

  it("lists browser tools that still need an answer, and hides them from the tool rows", () => {
    const v = project(msg([{ type: "tool-request_connection", toolCallId: "c4", state: "input-available", input: { reason: "x" } }]), new Map(), 1);
    expect(v.browserCalls).toEqual([{ toolCallId: "c4", name: "request_connection", input: { reason: "x" } }]);
    expect(v.msgs).toEqual([]);
  });

  it("records start and end times per tool call across chunks", () => {
    const clock: Clock = new Map();
    project(msg([{ type: "tool-plan_week", toolCallId: "c5", state: "input-available", input: { posts: 7 } }]), clock, 100);
    project(msg([{ type: "tool-plan_week", toolCallId: "c5", state: "output-available", input: { posts: 7 }, output: { summary: "s", items: [] } }]), clock, 400);
    expect(clock.get("c5")).toEqual({ start: 100, end: 400 });
  });

  it("surfaces a new brand profile from read_site", () => {
    const profile = { name: "Tempo", tagline: "t", summary: "s", audience: ["a", "b"], tone: ["c", "d"], pillars: ["e", "f", "g"], hashtags: ["h", "i"] };
    const v = project(msg([{ type: "tool-read_site", toolCallId: "c6", state: "output-available", input: { url: "tempo.so" }, output: { summary: "s", profile } }]), new Map(), 1);
    expect(v.profile).toEqual(profile);
    expect(v.msgs.at(-1)).toMatchObject({ kind: "list", title: "What I learned about Tempo" });
  });
});

describe("withToolOutput", () => {
  it("answers only the matching pending call", () => {
    const m = msg([
      { type: "tool-request_connection", toolCallId: "a", state: "input-available", input: {} },
      { type: "tool-critique_video", toolCallId: "b", state: "input-available", input: {} },
    ]);
    const next = withToolOutput(m, "a", { summary: "done" });
    expect(next.parts[0]).toMatchObject({ state: "output-available", output: { summary: "done" } });
    expect(next.parts[1]).toMatchObject({ state: "input-available" });
    expect(m.parts[0]).toMatchObject({ state: "input-available" }); // original untouched
  });
});

describe("publish card", () => {
  const input = { platform: "facebook", caption: "Hi", visibility: "private" };
  const card = (part: object) => project(msg([{ type: "tool-publish", toolCallId: "p1", input, ...part }]), new Map(), 1);

  it("asks for approval and lists it for the turn to wait on", () => {
    const v = card({ state: "approval-requested", approval: { id: "ap1" } });
    expect(v.msgs[0]).toMatchObject({ kind: "publish", state: "asking", approvalId: "ap1" });
    expect(v.approvals).toEqual([{ approvalId: "ap1", toolCallId: "p1" }]);
  });

  it("does not wait on automatic (policy) decisions", () => {
    expect(card({ state: "approval-requested", approval: { id: "ap1", isAutomatic: true } }).approvals).toEqual([]);
  });

  it("follows the part through posting, done and declined", () => {
    expect(card({ state: "approval-responded", approval: { id: "ap1", approved: true } }).msgs[0]).toMatchObject({ state: "posting" });
    expect(card({ state: "output-available", output: { status: "draft", id: "v1" } }).msgs[0]).toMatchObject({ state: "done", result: { status: "draft" } });
    expect(card({ state: "output-denied", approval: { id: "ap1", approved: false, isAutomatic: true, reason: "Posting is off" } }).msgs[0]).toMatchObject({ state: "declined", reason: "Posting is off" });
    expect(card({ state: "output-denied", approval: { id: "ap1", approved: false, reason: "The user chose not to post this." } }).msgs[0]).toMatchObject({ state: "declined", byUser: true });
  });

  it("records the user's answer the way the AI SDK expects", () => {
    const m = msg([{ type: "tool-publish", toolCallId: "p1", input, state: "approval-requested", approval: { id: "ap1" } }]);
    expect(withApproval(m, "ap1", true).parts[0]).toMatchObject({ state: "approval-responded", approval: { id: "ap1", approved: true } });
    expect(withApproval(m, "other", true).parts[0]).toMatchObject({ state: "approval-requested" });
  });
});
