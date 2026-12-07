import type { Platform } from "@/components/icons/brands";
import type { BrandProfile } from "@relay/shared/schemas";

/**
 * Onboarding runs outside the workspace store, so it hands its result over through sessionStorage:
 * the onboarding page writes it, the workspace takes it once on load and creates the project.
 */
export type Handoff = { id: string; name: string; url: string; profile?: BrandProfile; connected: Platform[]; goals?: { aims: string[]; perWeek: number } };

const KEY = "relay.onboarding";

/** `id` becomes the project's id, so taking the same handoff twice can't add it twice. */
export function saveHandoff(h: Omit<Handoff, "id">) {
  taken = null;
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...h, id: `proj_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}` }));
  } catch {
    /* storage blocked: the workspace simply opens without the new project */
  }
}

const SKIPPED = "relay.onboarding.skipped";

/** Someone who skips onboarding gets the sample workspace instead of being sent back to it. */
export function markSkipped() {
  try {
    sessionStorage.setItem(SKIPPED, "1");
  } catch {}
}
export function clearSkipped() {
  try {
    sessionStorage.removeItem(SKIPPED);
  } catch {}
}
export function skippedOnboarding() {
  try {
    return sessionStorage.getItem(SKIPPED) === "1";
  } catch {
    return true; // storage blocked: never trap anyone in onboarding
  }
}

/** Is a project from onboarding waiting to be picked up? (Doesn't take it.) */
export function hasHandoff() {
  try {
    return !!sessionStorage.getItem(KEY) || !!taken;
  } catch {
    return false;
  }
}

/** The handoff once taken, so a second call (React re-running an effect) still sees it. */
let taken: Handoff | null = null;

export function takeHandoff(): Handoff | null {
  taken = readHandoff() ?? taken;
  return taken;
}

function readHandoff(): Handoff | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const h = JSON.parse(raw) as Handoff;
    return typeof h?.id === "string" && typeof h?.name === "string" && typeof h?.url === "string" ? h : null;
  } catch {
    return null;
  }
}
