import { AppError } from "@/http/errors";
import { instagramDiscovery } from "@/integrations/social/meta";
import { median, type SourceAdapter, type SourcePost } from "./types";

/**
 * Instagram business discovery: a named business or creator account's public numbers, read through
 * the user's own linked Instagram account. There's no topic search without hashtag-search review,
 * so this only studies accounts.
 */
export function instagram(linked?: { userId: string; token: string }): SourceAdapter {
  return {
    platform: "instagram",
    supports: ["account"],
    unavailable: () => (linked ? undefined : "Instagram research reads through your linked Instagram account, and none is linked."),
    freshHours: 24,
    async fetch({ query, signal }) {
      const username = query.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").split(/[/?#]/)[0].toLowerCase();
      if (!/^[a-z0-9._]{1,30}$/.test(username)) throw new AppError("bad_request", "That doesn't look like an Instagram username.");
      const a = await instagramDiscovery(linked!.userId, linked!.token, username, signal);
      const views = (m: (typeof a.media)[number]) => m.view_count;
      const hasViews = a.media.some((m) => views(m) !== undefined);
      const normal = median(a.media.map((m) => (hasViews ? views(m) : m.like_count) ?? NaN));
      return a.media.map(
        (m): SourcePost => ({
          platform: "instagram",
          id: m.id,
          url: m.permalink ?? `https://www.instagram.com/${a.username}/`,
          author: a.username,
          text: m.caption ?? "",
          format: m.media_type === "VIDEO" ? "video" : m.media_type === "CAROUSEL_ALBUM" ? "carousel" : "image",
          postedAt: m.timestamp ?? "",
          counts: { views: views(m), likes: m.like_count, comments: m.comments_count },
          accountMedian: normal,
          followers: a.followers,
          cover: m.thumbnail_url ?? (m.media_type === "VIDEO" ? undefined : m.media_url),
        }),
      );
    },
  };
}
