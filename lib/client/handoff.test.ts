import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A minimal sessionStorage for the node test environment. */
function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() };
}

// Fresh module per test: the handoff module remembers what it took.
const load = () => import("./handoff");

describe("onboarding handoff", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("sessionStorage", memoryStorage());
  });
  afterEach(() => vi.unstubAllGlobals());

  it("hands a project over once, with a stable id", async () => {
    const h = await load();
    expect(h.hasHandoff()).toBe(false);
    h.saveHandoff({ name: "Cal.com", url: "cal.com", connected: [], goals: { aims: ["Get discovered"], perWeek: 5 } });
    expect(h.hasHandoff()).toBe(true);

    const first = h.takeHandoff();
    expect(first).toMatchObject({ name: "Cal.com", url: "cal.com", goals: { perWeek: 5 } });
    expect(first?.id).toMatch(/^proj_/);
    // React can run the loading effect twice: the second call must see the same project, not nothing.
    expect(h.takeHandoff()).toEqual(first);
    expect(sessionStorage.getItem("relay.onboarding")).toBeNull();
  });

  it("ignores a malformed handoff", async () => {
    sessionStorage.setItem("relay.onboarding", JSON.stringify({ name: "No id or url" }));
    const h = await load();
    expect(h.takeHandoff()).toBeNull();
  });

  it("remembers a skipped onboarding until it's cleared", async () => {
    const h = await load();
    expect(h.skippedOnboarding()).toBe(false);
    h.markSkipped();
    expect(h.skippedOnboarding()).toBe(true);
    h.clearSkipped();
    expect(h.skippedOnboarding()).toBe(false);
  });

  it("never traps anyone in onboarding when storage is blocked", async () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    });
    const h = await load();
    expect(h.skippedOnboarding()).toBe(true);
    expect(() => h.saveHandoff({ name: "x", url: "x.com", connected: [] })).not.toThrow();
    expect(h.takeHandoff()).toBeNull();
  });
});
