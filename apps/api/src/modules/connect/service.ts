import { env } from "@/config/env";
import { AppError, reportError } from "@/http";
import { exchangeCode, facebookPageFor, instagramFor, loginUrl, metaLoginAvailable } from "@/integrations/social/meta";
import { exchangeTikTokCode, freshTikTok, tiktokLoginAvailable, tiktokLoginUrl } from "@/integrations/social/tiktok";
import { accountsCookie, publicAccounts, readAccounts } from "@/security/session";
import type { CallbackQuery } from "./dto";
import { checkState, clearState, linkTestAccount, newState, parsePlatform, redirectUri, connectedPage, withAccount, type LinkPlatform, type ResultPage } from "./oauth";

type Redirect = { redirect: string; cookies: string[] };

export class ConnectService {
  /**
   * Which platforms can be connected here, and which accounts this visitor has linked (names only;
   * tokens never leave the encrypted cookie). TikTok's day-long access token is refreshed here when
   * it has expired, so posting later finds a working one.
   */
  status = async (cookie: string | undefined, signal: AbortSignal) => {
    const test = env.testAccounts;
    const accounts = readAccounts(cookie);
    const cookies: string[] = [];
    if (accounts.tiktok) {
      try {
        const fresh = await freshTikTok(accounts.tiktok, signal);
        if (fresh.refreshed) {
          accounts.tiktok = fresh.account;
          cookies.push(accountsCookie(accounts));
        }
      } catch (error) {
        // Only a login TikTok rejected is dropped; a timeout or outage keeps it for next time.
        if (!reportError("Refreshing the TikTok login failed", error).retryable) {
          delete accounts.tiktok;
          cookies.push(accountsCookie(accounts));
        }
      }
    }
    const status = {
      available: {
        facebook: metaLoginAvailable("facebook") || !!test.facebook,
        instagram: metaLoginAvailable("instagram") || !!test.instagram,
        tiktok: tiktokLoginAvailable(),
      },
      canPublish: { facebook: env.publishAllow.has("facebook"), instagram: env.publishAllow.has("instagram"), tiktok: env.publishAllow.has("tiktok") },
      testMode: !!(test.facebook || test.instagram),
      accounts: publicAccounts(accounts),
    };
    return { status, cookies };
  };

  /**
   * Opened in a popup. Sends the visitor to Facebook Login for Business (or TikTok Login Kit), or, in
   * development with test tokens in .env, links the test account directly.
   */
  start = async (name: string, useLogin: boolean, cookie: string | undefined, signal: AbortSignal): Promise<Redirect | ResultPage> => {
    const platform = parsePlatform(name);
    const state = newState(platform);
    if (platform === "tiktok") return { redirect: tiktokLoginUrl(state.value, redirectUri(platform)), cookies: [state.cookie] };

    if (!useLogin && env.testAccounts[platform]) {
      const account = await linkTestAccount(platform, signal);
      if (account) return connectedPage(platform, withAccount(cookie, platform, account));
    }
    if (!metaLoginAvailable(platform)) throw new AppError("not_configured", `Connecting ${platform} isn't set up on this server (Meta app keys missing).`);
    return { redirect: loginUrl(platform, state.value, redirectUri(platform)), cookies: [state.cookie] };
  };

  /** Where the login sends the visitor back: verify state, swap the code for a token, keep the account. */
  finish = async (name: string, q: CallbackQuery, cookie: string | undefined, signal: AbortSignal): Promise<ResultPage> => {
    const platform = parsePlatform(name);
    // Capped, since anyone can put text in this URL.
    if (q.error) throw new AppError("bad_request", (q.error_description ?? "The sign-in was cancelled.").slice(0, 160));
    checkState(cookie, platform, q.state ?? null);
    if (!q.code) throw new AppError("bad_request", "The sign-in didn't send back a code. Try again.");
    const account = await this.accountFor(platform, q.code, signal);
    return connectedPage(platform, withAccount(cookie, platform, account), [clearState]);
  };

  /** Forget this visitor's token for the platform. */
  disconnect = (name: string, cookie: string | undefined) => {
    const accounts = { ...readAccounts(cookie) };
    delete accounts[parsePlatform(name)];
    return { accounts: publicAccounts(accounts), cookie: accountsCookie(accounts) };
  };

  private accountFor = async (platform: LinkPlatform, code: string, signal: AbortSignal) => {
    if (platform === "tiktok") return exchangeTikTokCode(code, redirectUri(platform), signal);
    const userToken = await exchangeCode(code, redirectUri(platform), signal);
    return platform === "facebook" ? facebookPageFor(userToken, signal) : instagramFor(userToken, signal);
  };
}
