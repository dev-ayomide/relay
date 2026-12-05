import "server-only";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { RelayError, toPublicError } from "@/lib/errors";
import { accountsCookie, publicAccounts, readAccounts, type LinkedAccounts } from "@/lib/security/session";
import { checkFacebook, checkInstagram, type SocialPlatform } from "./meta";
import { tiktokLoginAvailable } from "./tiktok";

/** Platforms a visitor can link (Meta ones plus TikTok). */
export type LinkPlatform = SocialPlatform | "tiktok";
import { originOf } from "@/lib/http";

export const PLATFORMS: LinkPlatform[] = ["facebook", "instagram", "tiktok"];
const STATE_COOKIE = "relay_oauth_state";

export function parsePlatform(p: string): LinkPlatform {
  if (p === "facebook" || p === "instagram") return p;
  if (p === "tiktok") {
    if (!tiktokLoginAvailable()) throw new RelayError("not_configured", "TikTok isn't set up on this server yet (no TikTok app keys).", { retryable: false });
    return p;
  }
  throw new RelayError("bad_request", "Unknown platform.", { retryable: false });
}

export const redirectUri = (p: LinkPlatform) => `${env.appUrl}/api/connect/${p}/callback`;

/** A one-time state value, bound to the platform, kept in a short-lived httpOnly cookie (CSRF guard). */
export function newState(p: LinkPlatform) {
  const value = `${p}.${randomBytes(18).toString("base64url")}`;
  const secure = env.isProd ? "; Secure" : "";
  return { value, cookie: `${STATE_COOKIE}=${value}; Path=/api/connect; HttpOnly; SameSite=Lax; Max-Age=600${secure}` };
}

export function checkState(req: Request, p: LinkPlatform, returned: string | null) {
  const stored = req.headers
    .get("cookie")
    ?.split(/;\s*/)
    .find((c) => c.startsWith(`${STATE_COOKIE}=`))
    ?.slice(STATE_COOKIE.length + 1);
  const ok = !!stored && !!returned && stored.length === returned.length && timingSafeEqual(Buffer.from(stored), Buffer.from(returned)) && stored.startsWith(`${p}.`);
  if (!ok) throw new RelayError("bad_request", "The sign-in couldn't be verified (it may have expired). Try connecting again.", { retryable: false });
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

export function withAccount<P extends LinkPlatform>(req: Request, p: P, account: NonNullable<LinkedAccounts[P]>) {
  return { ...readAccounts(req), [p]: account } as LinkedAccounts;
}

/**
 * The page the login popup ends on: it tells the app window what happened and closes. If the
 * popup was blocked and this opened as a full page, it links back to the workspace instead.
 */
export function resultPage(req: Request, p: LinkPlatform | null, outcome: { ok: true; accounts: LinkedAccounts } | { ok: false; error: unknown }, extraCookies: string[] = []) {
  const payload = outcome.ok
    ? { source: "relay-connect", platform: p, ok: true, accounts: publicAccounts(outcome.accounts) }
    : { source: "relay-connect", platform: p, ok: false, error: toPublicError(outcome.error).message };
  // JSON inside a <script>: escape "<" so no value can close the tag.
  const json = JSON.stringify(payload).replace(/</g, "\\u003c");
  const title = outcome.ok ? "Connected" : "Couldn't connect";
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:14px system-ui,sans-serif;display:grid;place-items:center;height:100vh;margin:0;color:#0b0b0c}a{color:#5b5bf6}</style></head>
<body><div id="m">${title}. You can close this window.</div><p><a href="/">Back to Relay</a></p>
<script>const d=${json};try{if(window.opener){window.opener.postMessage(d,${JSON.stringify(originOf(req))});window.close()}else{document.getElementById("m").textContent=d.ok?"Connected.":d.error}}catch(e){}</script></body></html>`;
  const headers = new Headers({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  if (outcome.ok) headers.append("Set-Cookie", accountsCookie(outcome.accounts));
  for (const c of extraCookies) headers.append("Set-Cookie", c);
  return new Response(html, { status: outcome.ok ? 200 : 400, headers });
}
