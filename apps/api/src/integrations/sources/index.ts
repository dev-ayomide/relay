import type { Source } from "@relay/shared/schemas";
import { bluesky } from "./bluesky";
import { instagram } from "./instagram";
import { tiktok } from "./tiktok";
import type { SourceAdapter } from "./types";
import { youtube } from "./youtube";

export type { About, Lookup, SourceAdapter, SourcePost } from "./types";
export { headline, median } from "./types";

/** Every research source, in the order they're tried and shown. Instagram reads through the user's own account. */
export function sources(linked: { instagram?: { userId: string; token: string } } = {}): Record<Source, SourceAdapter> {
  return { tiktok, youtube, bluesky, instagram: instagram(linked.instagram) };
}
