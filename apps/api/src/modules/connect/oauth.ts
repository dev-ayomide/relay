import { randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/config/env";
import { cookieValue } from "@/http/cookies";
import { AppError } from "@/http/errors";
import { accountsCookie, publicAccounts, readAccounts, type LinkedAccounts } from "@/security/session";
import { checkFacebook, checkInstagram, type SocialPlatform } from "@/integrations/social/meta";
import { tiktokLoginAvailable } from "@/integrations/social/tiktok";

/** Platforms a visitor can link (Meta ones plus TikTok). */
export type LinkPlatform = SocialPlatform | "tiktok";

const PLATFORMS: LinkPlatform[] = ["facebook", "instagram", "tiktok"];
const STATE_COOKIE = "relay_oauth_state";

export function parsePlatform(p: string): LinkPlatform {
  if (p === "facebook" || p === "instagram") return p;
  if (p === "tiktok") {
    if (!tiktokLoginAvailable()) throw new AppError("not_configured", "TikTok isn't set up on this server yet (no TikTok app keys).");
    return p;
  }
  throw new AppError("bad_request", "Unknown platform.");
}

export const redirectUri = (p: LinkPlatform) => `${env.appUrl}/api/connect/${p}/callback`;

/** A one-time state value, bound to the platform, kept in a short-lived httpOnly cookie (CSRF guard). */
export function newState(p: LinkPlatform) {
  const value = `${p}.${randomBytes(18).toString("base64url")}`;
  const secure = env.isProd ? "; Secure" : "";
  return { value, cookie: `${STATE_COOKIE}=${value}; Path=/api/connect; HttpOnly; SameSite=Lax; Max-Age=600${secure}` };
}

export function checkState(cookieHeader: string | undefined, p: LinkPlatform, returned: string | null) {
  const stored = cookieValue(cookieHeader, STATE_COOKIE);
  const ok = !!stored && !!returned && stored.length === returned.length && timingSafeEqual(Buffer.from(stored), Buffer.from(returned)) && stored.startsWith(`${p}.`);
  if (!ok) throw new AppError("bad_request", "The sign-in couldn't be verified (it may have expired). Try connecting again.");
}
export const clearState = `${STATE_COOKIE}=; Path=/api/connect; HttpOnly; SameSite=Lax; Max-Age=0`;

/** Development shortcut: link the test account from .env, after checking its token still works. */
export async function linkTestAccount(p: SocialPlatform, signal?: AbortSignal): Promise<LinkedAccounts[SocialPlatform]> {
  if (p === "facebook") {
    const t = env.testAccounts.facebook;
    if (!t) return undefined;
    return checkFacebook(t.pageId, t.token, signal);
  }
  const t = env.testAccounts.instagram;
  if (!t) return undefined;
  return checkInstagram(t.userId, t.token, signal);
}

export function withAccount<P extends LinkPlatform>(cookieHeader: string | undefined, p: P, account: NonNullable<LinkedAccounts[P]>) {
  return { ...readAccounts(cookieHeader), [p]: account } as LinkedAccounts;
}

export type ResultPage = { status: number; html: string; cookies: string[] };

export const connectedPage = (p: LinkPlatform, accounts: LinkedAccounts, cookies: string[] = []): ResultPage => ({
  status: 200,
  html: popupHtml("Connected", { platform: p, ok: true, accounts: publicAccounts(accounts) }),
  cookies: [accountsCookie(accounts), ...cookies],
});

export const failedPage = (platform: string | undefined, error: AppError): ResultPage => ({
  status: error.status,
  html: popupHtml("Couldn't connect", { platform: PLATFORMS.find((p) => p === platform) ?? null, ok: false, error: error.message }),
  cookies: [clearState],
});

/** Tells the app window what happened and closes; opened as a full page, it links back instead. */
function popupHtml(title: string, result: Record<string, unknown>) {
  // JSON inside a <script>: escape "<" so no value can close the tag.
  const json = JSON.stringify({ source: "relay-connect", ...result }).replace(/</g, "\\u003c");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:14px system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0;color:#0b0b0c}a{color:#5b5bf6}</style></head>
<body><div id="m">${title}. You can close this window.</div><p><a href="/">Back to Relay</a></p>
<script>const d=${json};try{if(window.opener){window.opener.postMessage(d,${JSON.stringify(new URL(env.appUrl).origin)});window.close()}else{document.getElementById("m").textContent=d.ok?"Connected.":d.error}}catch(e){}</script></body></html>`;
}
