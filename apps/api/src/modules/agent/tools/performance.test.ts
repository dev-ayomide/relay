import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/http/errors";
import type { InsightsOutput } from "@relay/shared/insights";
import type { ToolContext } from "./context";

// Every network edge is mocked: the platforms, the scraper, the research service and the model.
const facebookPosts = vi.fn();
const profileTikToks = vi.fn();
const lastScrape = vi.fn();
const generateText = vi.fn();

vi.mock("@/integrations/social/meta", () => ({ facebookPosts: (...a: unknown[]) => facebookPosts(...a), instagramPosts: vi.fn() }));
vi.mock("@/integrations/social/tiktok", () => ({ freshTikTok: vi.fn(), tiktokPosts: vi.fn() }));
vi.mock("@/integrations/sources/tiktok-scraper", async (orig) => ({ ...(await orig<typeof import("@/integrations/sources/tiktok-scraper")>()), profileTikToks: (...a: unknown[]) => profileTikToks(...a) }));
vi.mock("@/modules/research/service", () => ({ ResearchService: class { latestForHashtags = (...a: unknown[]) => lastScrape(...a); } }));
vi.mock("@/ai/models", () => ({ CALL: {}, modelFor: () => "test-model" }));
vi.mock("ai", async (orig) => ({ ...(await orig<typeof import("ai")>()), generateText: (...a: unknown[]) => generateText(...a) }));

const { getPerformance } = await import("./performance");

const recent = new Date(Date.now() - 2 * 86_400_000).toISOString();
const project: ToolContext["project"] = {
  id: "p",
  name: "Tempo",
  url: "tempo.so",
  tagline: "Focus",
  connected: ["facebook"],
  profile: { name: "Tempo", tagline: "Focus", summary: "s", audience: ["a"], tone: ["t"], pillars: ["p"], hashtags: ["deepwork", "focus"] },
};

function run(input: { handle?: string }, accounts: ToolContext["accounts"] = {}) {
  const writes: unknown[] = [];
  const t = getPerformance({ writer: { write: (p: unknown) => writes.push(p) } as unknown as ToolContext["writer"], project, accounts, origin: "http://localhost", timezone: "UTC", freshTikTok: async () => { throw new Error("unused"); }, memory: {} as ToolContext["memory"] });
  const out = t.execute!(input, { toolCallId: "c1", messages: [], abortSignal: new AbortController().signal, context: {} } as Parameters<NonNullable<typeof t.execute>>[1]) as Promise<InsightsOutput>;
  return { out, writes };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  lastScrape.mockResolvedValue({ fetchedAt: new Date(recent), posts: [1, 2, 3].map((i) => ({ counts: { views: i * 10_000, likes: i * 500, comments: 0, shares: 0 } })) });
  generateText.mockResolvedValue({ output: { headline: "Views are up 20%.", takeaways: ["Best post: 15k views."], next: ["Post the confession format again."] } });
});

describe("get_performance", () => {
  it("asks for an account or a handle when there's nothing to read", async () => {
    await expect(run({}).out).rejects.toThrow(/no linked account/i);
    expect(generateText).not.toHaveBeenCalled();
  });

  it("rejects something that isn't a TikTok handle before scraping", async () => {
    await expect(run({ handle: "not a handle!" }).out).rejects.toThrow(/doesn't look like a TikTok handle/);
    expect(profileTikToks).not.toHaveBeenCalled();
  });

  it("reads a public profile, compares it with the niche, and draws the canvas node", async () => {
    profileTikToks.mockResolvedValue([{ id: "1", caption: "Hook", at: recent, views: 20_000, likes: 1_000, comments: 0, shares: 0, saves: 0, followers: 900 }]);
    const { out, writes } = run({ handle: "https://www.tiktok.com/@Tempo.App" });
    const r = await out;

    expect(profileTikToks).toHaveBeenCalledWith("tempo.app", expect.anything());
    expect(lastScrape).toHaveBeenCalledWith(["deepwork", "focus"], "tiktok");
    expect(r.accounts[0]).toMatchObject({ handle: "@tempo.app", source: "public", followers: 900, medianViews: 20_000, niche: { views: 1 } });
    expect(r.benchmarks).toMatchObject({ tiktok: { medianViews: 20_000 } });
    expect(r.headline).toBe("Views are up 20%.");
    // The model only sees measured facts.
    expect(String(generateText.mock.calls[0][0].prompt)).toContain("Niche median (3 top posts)");
    const last = writes.at(-1) as { data: { status: string; data: { insights: unknown[] } } };
    expect(last.data.status).toBe("done");
    expect(last.data.data.insights).toHaveLength(1);
  });

  it("reports an account it couldn't read and still answers from the others", async () => {
    facebookPosts.mockRejectedValue(new AppError("not_configured", "Your Meta login has expired or was revoked. Reconnect the account."));
    profileTikToks.mockResolvedValue([{ id: "1", caption: "Hook", at: recent, views: 500, likes: 20, comments: 0, shares: 0, saves: 0 }]);
    const r = await run({ handle: "@tempo" }, { facebook: { pageId: "1", name: "Tempo", token: "t" } }).out;

    expect(r.accounts.map((a) => a.handle)).toEqual(["@tempo"]);
    expect(r.skipped).toEqual([{ what: "Facebook (linked)", why: expect.stringMatching(/expired/) }]);
    expect(String(generateText.mock.calls[0][0].prompt)).toContain("Couldn't read: Facebook (linked)");
  });

  it("fails with every reason when no account can be read", async () => {
    facebookPosts.mockRejectedValue(new AppError("upstream", "Meta is rate-limiting this account."));
    profileTikToks.mockResolvedValue([]);
    await expect(run({ handle: "@private_one" }, { facebook: { pageId: "1", name: "Tempo", token: "t" } }).out).rejects.toThrow(/rate-limiting[\s\S]*no public TikToks/);
    expect(generateText).not.toHaveBeenCalled();
  });

  it("works without research: no benchmark, no comparison, and the model is told why", async () => {
    lastScrape.mockResolvedValue(undefined);
    facebookPosts.mockResolvedValue({ name: "Tempo", followers: 50, posts: [{ id: "a", caption: "Hi", at: recent, likes: 4, comments: 1, shares: 0 }] });
    const r = await run({}, { facebook: { pageId: "1", name: "Tempo", token: "t" } }).out;
    expect(lastScrape).toHaveBeenCalledWith(["deepwork", "focus"], "facebook");
    expect(r.benchmarks).toBeUndefined();
    expect(r.accounts[0]).toMatchObject({ platform: "facebook", followers: 50, medianInteractions: 5 });
    expect(r.accounts[0].niche).toBeUndefined();
    expect(String(generateText.mock.calls[0][0].prompt)).toContain("No niche research from the last week for Facebook");
  });

  it("puts the latest post against the account's normal", async () => {
    const day = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
    profileTikToks.mockResolvedValue([1, 2, 3, 4, 5].map((d) => ({ id: String(d), caption: `Post ${d}`, at: day(d), views: d === 1 ? 9_000 : 3_000, likes: 10, comments: 0, shares: 0, saves: 0 })));
    const r = await run({ handle: "@tempo" }).out;
    expect(r.accounts[0].latest).toMatchObject({ id: "1", vsNormal: 3 });
    expect(r.accounts[0].standouts.map((p) => p.id)).toEqual(["1"]);
    expect(String(generateText.mock.calls[0][0].prompt)).toContain("at 3× this account's normal");
  });
});
