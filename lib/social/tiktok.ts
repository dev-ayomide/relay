import "server-only";
import { env } from "@/lib/env";
import { RelayError, isAbort } from "@/lib/errors";
import { pause } from "@/lib/async";
import type { PublishResult } from "./meta";

/**
 * TikTok: Login Kit for Web and the Content Posting API (Direct Post, file upload).
 * Docs: developers.tiktok.com/doc/login-kit-web, developers.tiktok.com/doc/content-posting-api-get-started
 *
 * Until TikTok audits the app, every post must be SELF_ONLY (visible only to the creator) and
 * the account must be private; sandbox apps can only sign in the target users added in the portal.
 */

const API = "https://open.tiktokapis.com/v2";
/** Scopes must also be added to the app in TikTok's portal, or the login fails. */
const SCOPES = env.tiktok.scopes;

export type TikTokAccount = { openId: string; name: string; token: string; refresh: string; expiresAt: number };

export const tiktokLoginAvailable = () => !!(env.tiktok.clientKey && env.tiktok.clientSecret);

export function tiktokLoginUrl(state: string, redirectUri: string) {
  const qs = new URLSearchParams({ client_key: env.tiktok.clientKey!, scope: SCOPES, response_type: "code", redirect_uri: redirectUri, state });
  return `https://www.tiktok.com/v2/auth/authorize/?${qs}`;
}

type TikTokError = { code?: string; message?: string; log_id?: string };

/** Turn TikTok's error codes into something a person can act on. */
function tiktokError(e: TikTokError | undefined, status: number, what: string): RelayError {
  console.error(`[relay] TikTok ${what} failed`, { status, code: e?.code, log_id: e?.log_id, message: e?.message });
  const code = e?.code ?? "";
  if (code === "access_token_invalid" || status === 401) return new RelayError("not_configured", "Your TikTok login has expired. Reconnect TikTok.", { retryable: false });
  if (code === "scope_not_authorized") return new RelayError("not_configured", "TikTok didn't grant posting permission. Reconnect TikTok and allow posting.", { retryable: false });
  if (code === "spam_risk_too_many_posts" || code === "spam_risk_user_banned_from_posting") return new RelayError("upstream", "TikTok won't take more posts from this account right now. Try again later.", { retryable: false });
  if (code === "unaudited_client_can_only_post_to_private_accounts") return new RelayError("not_configured", "This TikTok app isn't audited yet, so it can only post to a private account. Make the account private in TikTok, then try again.", { retryable: false });
  if (code === "rate_limit_exceeded" || status === 429) return new RelayError("upstream", "TikTok is rate-limiting this account. Try again in a minute.", { retryable: true });
  return new RelayError("upstream", `TikTok couldn't ${what}${e?.message ? `: ${e.message}` : ""}.`, { retryable: status >= 500 });
}

async function call<T>(path: string, what: string, init: { token?: string; body?: unknown; form?: URLSearchParams; method?: "GET" | "POST"; signal?: AbortSignal }): Promise<T> {
  const timeout = AbortSignal.timeout(30_000);
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method: init.method ?? "POST",
      headers: {
        ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
        ...(init.form ? { "Content-Type": "application/x-www-form-urlencoded" } : init.body ? { "Content-Type": "application/json; charset=UTF-8" } : {}),
      },
      body: init.form ?? (init.body ? JSON.stringify(init.body) : undefined),
      signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
    });
  } catch (e) {
    if (init.signal?.aborted) throw e;
    if (timeout.aborted || isAbort(e)) throw new RelayError("timeout", `TikTok didn't answer in time (${what}).`);
    throw new RelayError("upstream", `Couldn't reach TikTok (${what}).`, { cause: e });
  }
  const body = (await res.json().catch(() => null)) as ({ data?: T; error?: TikTokError } & Record<string, unknown>) | null;
  // OAuth endpoints answer flat ({ access_token, ... } or { error, error_description }); the rest wrap in { data, error }.
  if (path.startsWith("/oauth/")) {
    if (!res.ok || !body || typeof body.error === "string") throw tiktokError({ code: String(body?.error ?? ""), message: String(body?.error_description ?? "") }, res.status, what);
    return body as T;
  }
  if (!res.ok || !body || (body.error?.code && body.error.code !== "ok")) throw tiktokError(body?.error, res.status, what);
  return body.data as T;
}

type TokenResponse = { access_token: string; refresh_token: string; open_id: string; expires_in: number };

const toAccount = (t: TokenResponse, name: string): TikTokAccount => ({ openId: t.open_id, name, token: t.access_token, refresh: t.refresh_token, expiresAt: Date.now() + (t.expires_in - 120) * 1000 });

export async function exchangeTikTokCode(code: string, redirectUri: string, signal?: AbortSignal): Promise<TikTokAccount> {
  const t = await call<TokenResponse>("/oauth/token/", "finish signing in", {
    form: new URLSearchParams({ client_key: env.tiktok.clientKey!, client_secret: env.tiktok.clientSecret!, code, grant_type: "authorization_code", redirect_uri: redirectUri }),
    signal,
  });
  const me = await call<{ user: { display_name?: string } }>("/user/info/?fields=open_id,display_name", "read your profile", { method: "GET", token: t.access_token, signal }).catch(() => ({ user: { display_name: undefined } }));
  return toAccount(t, me.user.display_name || "TikTok");
}

/** Access tokens last a day; refresh tokens a year. Returns the account with a usable token. */
export async function freshTikTok(a: TikTokAccount, signal?: AbortSignal): Promise<{ account: TikTokAccount; refreshed: boolean }> {
  if (Date.now() < a.expiresAt) return { account: a, refreshed: false };
  const t = await call<TokenResponse>("/oauth/token/", "refresh the login", {
    form: new URLSearchParams({ client_key: env.tiktok.clientKey!, client_secret: env.tiktok.clientSecret!, grant_type: "refresh_token", refresh_token: a.refresh }),
    signal,
  });
  return { account: toAccount(t, a.name), refreshed: true };
}

export type CreatorInfo = {
  creator_nickname: string;
  creator_username: string;
  privacy_level_options: string[];
  comment_disabled: boolean;
  duet_disabled: boolean;
  stitch_disabled: boolean;
  max_video_post_duration_sec: number;
};

export const creatorInfo = (token: string, signal?: AbortSignal) => call<CreatorInfo>("/post/publish/creator_info/query/", "check the account", { token, body: {}, signal });

type Step = (detail: string, progress?: number) => void;

/**
 * Direct Post with a file upload: creator info → init → upload the bytes → wait for TikTok.
 * Privacy is SELF_ONLY unless the creator's options allow (and the user chose) more.
 */
export async function publishTikTok(o: { token: string; video: ArrayBuffer; title: string; seconds: number; onStep: Step; signal?: AbortSignal }): Promise<PublishResult> {
  o.onStep("Checking the TikTok account", 0.1);
  const info = await creatorInfo(o.token, o.signal);
  if (!info.privacy_level_options.includes("SELF_ONLY")) throw new RelayError("upstream", "TikTok won't let this account post privately right now.", { retryable: false });
  if (o.seconds > info.max_video_post_duration_sec) throw new RelayError("bad_request", `This account can post videos up to ${info.max_video_post_duration_sec}s; this one is ${o.seconds}s.`, { retryable: false });

  const size = o.video.byteLength;
  if (size > 64 * 1024 * 1024) throw new RelayError("bad_request", "The video is too large to post in one piece (64 MB).", { retryable: false });
  o.onStep("Starting the upload", 0.2);
  const init = await call<{ publish_id: string; upload_url: string }>("/post/publish/video/init/", "start the upload", {
    token: o.token,
    body: {
      post_info: { title: o.title.slice(0, 2200), privacy_level: "SELF_ONLY", disable_comment: true, disable_duet: true, disable_stitch: true, video_cover_timestamp_ms: 1000 },
      source_info: { source: "FILE_UPLOAD", video_size: size, chunk_size: size, total_chunk_count: 1 },
    },
    signal: o.signal,
  });

  o.onStep(`Uploading ${(size / 1e6).toFixed(1)} MB`, 0.35);
  const up = await fetch(init.upload_url, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "Content-Length": String(size), "Content-Range": `bytes 0-${size - 1}/${size}` },
    body: o.video,
    signal: o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000),
  }).catch((e) => {
    throw new RelayError("upstream", "The video upload to TikTok failed.", { cause: e });
  });
  if (!up.ok) throw new RelayError("upstream", `The video upload to TikTok failed (${up.status}).`);

  for (let i = 0; i < 40; i++) {
    const s = await call<{ status: string; fail_reason?: string; publicaly_available_post_id?: string[] }>("/post/publish/status/fetch/", "check the post", { token: o.token, body: { publish_id: init.publish_id }, signal: o.signal });
    if (s.status === "PUBLISH_COMPLETE") return { id: init.publish_id, status: "draft" };
    if (s.status === "FAILED") throw new RelayError("upstream", `TikTok couldn't post it${s.fail_reason ? ` (${s.fail_reason.replace(/_/g, " ")})` : ""}.`, { retryable: false });
    o.onStep(`TikTok is processing the video (${s.status.toLowerCase().replace(/_/g, " ")})`, 0.5 + Math.min(0.45, i * 0.02));
    await pause(3000, o.signal);
  }
  return { id: init.publish_id, status: "processing" };
}
