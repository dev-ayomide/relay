import { env } from "@/config/env";
import { AppError } from "@/http/errors";
import { request } from "@/integrations/request";
import { median, type SourceAdapter, type SourcePost } from "./types";

/**
 * YouTube Data API v3. The key allows 10,000 units a day: a search costs 100 (so about 100 a day),
 * every lookup below costs 1. Ranking against each channel's own normal (the median views of its
 * last 15 uploads) adds 2 units per channel.
 */
const API = "https://www.googleapis.com/youtube/v3";
const DAYS = 90;
const NORMAL_FOR = 8;

type Video = {
  id: string;
  snippet: { title: string; description?: string; channelId: string; channelTitle: string; publishedAt: string; thumbnails?: Record<string, { url: string }> };
  statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
  contentDetails?: { duration?: string };
};
type Channel = { id: string; statistics?: { subscriberCount?: string; hiddenSubscriberCount?: boolean }; contentDetails?: { relatedPlaylists?: { uploads?: string } } };

async function yt<T>(path: string, params: Record<string, string>, what: string, signal?: AbortSignal): Promise<T> {
  const qs = new URLSearchParams({ ...params, key: env.youtubeKey ?? "" });
  const res = await request("YouTube", `${API}/${path}?${qs}`, { what, timeoutMs: 15_000, signal });
  const body = (await res.json().catch(() => null)) as (T & { error?: { message?: string; errors?: { reason?: string }[] } }) | null;
  if (res.ok && body && !body.error) return body;
  const reason = body?.error?.errors?.[0]?.reason;
  if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") throw new AppError("upstream", "YouTube's daily research limit is used up. It resets at midnight Pacific time.", { retryable: false });
  if (res.status === 400 && /key/i.test(body?.error?.message ?? "")) throw new AppError("not_configured", "YouTube rejected our API key.");
  throw new AppError("upstream", `YouTube couldn't ${what} (${res.status}).`);
}

const n = (s?: string) => (s === undefined ? undefined : Number(s));
const seconds = (iso?: string) => {
  const m = iso?.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  return m ? +(m[1] ?? 0) * 3600 + +(m[2] ?? 0) * 60 + +(m[3] ?? 0) : undefined;
};

/** The video id in a youtube.com or youtu.be link (watch, shorts, embed), or "" if there isn't one. */
export function videoIdFrom(url: string) {
  const m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/i);
  return m ? m[1] : "";
}

const videos = async (ids: string[], signal?: AbortSignal) =>
  ids.length ? (await yt<{ items: Video[] }>("videos", { part: "snippet,statistics,contentDetails", id: ids.slice(0, 50).join(","), maxResults: "50" }, "read video stats", signal)).items : [];

const channels = async (params: Record<string, string>, signal?: AbortSignal) => (await yt<{ items?: Channel[] }>("channels", { part: "statistics,contentDetails", ...params }, "read channels", signal)).items ?? [];

/** Median views of a channel's latest uploads. */
async function channelNormal(c: Channel, signal?: AbortSignal) {
  const uploads = c.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) return undefined;
  const list = await yt<{ items?: { contentDetails: { videoId: string } }[] }>("playlistItems", { part: "contentDetails", playlistId: uploads, maxResults: "15" }, "read a channel's uploads", signal);
  const stats = await videos((list.items ?? []).map((i) => i.contentDetails.videoId), signal);
  return median(stats.map((v) => n(v.statistics?.viewCount) ?? NaN));
}

function toSource(v: Video, c?: Channel, normal?: number): SourcePost {
  const t = v.snippet.thumbnails ?? {};
  return {
    platform: "youtube",
    id: v.id,
    url: `https://www.youtube.com/watch?v=${v.id}`,
    author: v.snippet.channelTitle,
    text: `${v.snippet.title}${v.snippet.description ? `\n${v.snippet.description.slice(0, 300)}` : ""}`,
    format: "video",
    postedAt: v.snippet.publishedAt,
    counts: { views: n(v.statistics?.viewCount), likes: n(v.statistics?.likeCount), comments: n(v.statistics?.commentCount) },
    accountMedian: normal,
    followers: c?.statistics?.hiddenSubscriberCount ? undefined : n(c?.statistics?.subscriberCount),
    cover: (t.high ?? t.medium ?? t.default)?.url,
    seconds: seconds(v.contentDetails?.duration),
    videoId: v.id,
  };
}

/** Videos with their channels, and the channel normal for the first few channels. */
async function withChannels(vs: Video[], signal?: AbortSignal) {
  const ids = [...new Set(vs.map((v) => v.snippet.channelId))];
  const cs = new Map((ids.length ? await channels({ id: ids.slice(0, 50).join(",") }, signal) : []).map((c) => [c.id, c]));
  const normals = new Map<string, number | undefined>();
  await Promise.all(ids.slice(0, NORMAL_FOR).map(async (id) => cs.get(id) && normals.set(id, await channelNormal(cs.get(id)!, signal).catch(() => undefined))));
  return vs.map((v) => toSource(v, cs.get(v.snippet.channelId), normals.get(v.snippet.channelId)));
}

export const youtube: SourceAdapter = {
  platform: "youtube",
  supports: ["topic", "account", "post"],
  unavailable: () => (env.youtubeKey ? undefined : "YouTube research isn't set up on this server (no YOUTUBE_API_KEY)."),
  freshHours: 24,
  async fetch({ about, query, signal }) {
    if (about === "post") {
      const id = videoIdFrom(query);
      if (!id) throw new AppError("bad_request", "That isn't a YouTube video link.");
      return withChannels(await videos([id], signal), signal);
    }
    if (about === "account") {
      const handle = query.trim().replace(/^https?:\/\/(www\.)?youtube\.com\//i, "").replace(/^@?/, "@").split(/[/?#]/)[0];
      const [c] = await channels({ forHandle: handle }, signal);
      if (!c) throw new AppError("bad_request", `No YouTube channel found for ${handle}.`, { retryable: false });
      const uploads = c.contentDetails?.relatedPlaylists?.uploads;
      const list = uploads ? await yt<{ items?: { contentDetails: { videoId: string } }[] }>("playlistItems", { part: "contentDetails", playlistId: uploads, maxResults: "20" }, "read the channel's uploads", signal) : { items: [] };
      const vs = await videos((list.items ?? []).map((i) => i.contentDetails.videoId), signal);
      const normal = median(vs.map((v) => n(v.statistics?.viewCount) ?? NaN));
      return vs.map((v) => toSource(v, c, normal));
    }
    const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
    const found = await yt<{ items: { id: { videoId?: string } }[] }>("search", { part: "id", type: "video", q: query, maxResults: "15", order: "relevance", publishedAfter: since }, "search videos", signal);
    return withChannels(await videos(found.items.map((i) => i.id.videoId).filter((x): x is string => !!x), signal), signal);
  },
};
