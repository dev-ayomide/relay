import { describe, expect, it } from "vitest";
import { groupsFor, pickTools } from "./phases";
import { agentInstructions } from "./instructions";

const project = { id: "p", name: "Tempo", url: "tempo.so", tagline: "Focus", connected: [], profile: { name: "Tempo", tagline: "Focus", summary: "s", audience: ["a"], tone: ["t"], pillars: ["p"], hashtags: ["focus"] } };

describe("activeTools", () => {
  it("picks the groups a message points at", () => {
    expect(groupsFor("How are my posts doing?")).toEqual(["understand"]);
    expect(groupsFor("Write 5 hooks for TikTok")).toEqual(["create"]);
    // A product feature named "Calendar" isn't a request to plan.
    expect(groupsFor("Write 3 hooks about the new Google Calendar sync")).toEqual(["create"]);
    expect(groupsFor("Plan next week")).toEqual(["distribute"]);
    expect(groupsFor("Make me a weekly plan")).toContain("distribute");
    expect(groupsFor("Answer the comments on my last post")).toEqual(["distribute"]);
    expect(groupsFor("Make a carousel and post it to Instagram")).toEqual(["create", "distribute"]);
    expect(groupsFor("Keep an eye on @rival for me")).toContain("later");
    expect(groupsFor("Check how it did again next Thursday")).toContain("later");
    expect(groupsFor("Remind me to look at the launch numbers in 3 days")).toContain("later");
    expect(groupsFor("What's worth posting about in these release notes? [Attached file \"n.pdf\" (2 KB, sourceUrl: https://x/sources/a.pdf)]")).toContain("understand");
  });

  it("shows every tool when the message names nothing, or when a run resumes", () => {
    expect(groupsFor("yes, do it")).toEqual(["understand", "create", "distribute", "later"]);
    expect(pickTools("chat", { latest: "Write hooks", resuming: true, hasProfile: true }).groups).toHaveLength(4);
  });

  it("keeps memory and linking in every chat, and read_source until there's a profile", () => {
    const t = pickTools("chat", { latest: "Write 5 hooks", hasProfile: false }).tools;
    expect(t).toEqual(expect.arrayContaining(["write_brief", "draft_content", "recall", "remember", "forget", "request_connection", "read_source"]));
    expect(t).not.toContain("publish");
    expect(t).not.toContain("research");
    expect(pickTools("chat", { latest: "Write 5 hooks", hasProfile: true }).tools).not.toContain("read_source");
  });

  it("gives background runs a fixed set, without linking or video tools", () => {
    const wake = pickTools("wake", { hasProfile: true }).tools;
    expect(wake).toEqual(expect.arrayContaining(["research", "get_performance", "plan_calendar", "recall"]));
    expect(wake).not.toContain("make_media");
    expect(wake).not.toContain("request_connection");
    expect(wake).not.toContain("publish");
  });

  it("leaves out instruction lines about tools the run can't see", () => {
    const tools = pickTools("chat", { latest: "How are my posts doing?", hasProfile: true }).tools;
    const some = agentInstructions(project, tools);
    const all = agentInstructions(project);
    expect(some).toContain("get_performance reads real numbers");
    expect(some).not.toContain("make_media makes");
    expect(some).not.toContain("Posting is real");
    expect(all).toContain("make_media makes");
    expect(all).toContain("reply finds comments");
    expect(some.length).toBeLessThan(all.length * 0.75);
  });
});
