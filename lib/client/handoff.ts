import type { Platform } from "@/components/icons/brands";
import type { BrandProfile } from "@/lib/agent/schemas";

/**
 * Onboarding runs outside the workspace store, so it hands its result over through sessionStorage:
 * the onboarding page writes it, the workspace takes it once on load and creates the project.
 */
export type Handoff = { name: string; url: string; profile?: BrandProfile; connected: Platform[] };

const KEY = "relay.onboarding";

export function saveHandoff(h: Handoff) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(h));
  } catch {
    /* storage blocked: the workspace simply opens without the new project */
  }
}

export function takeHandoff(): Handoff | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const h = JSON.parse(raw) as Handoff;
    return typeof h?.name === "string" && typeof h?.url === "string" ? h : null;
  } catch {
    return null;
  }
}
