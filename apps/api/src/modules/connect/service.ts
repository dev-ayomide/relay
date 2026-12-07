import type { Me } from "@relay/shared/workspace";
import { env } from "@/config/env";
import { AppError } from "@/http";
import { exchangeCode, facebookPageFor, instagramFor, metaLoginAvailable, loginUrl } from "@/integrations/social/meta";
import { exchangeTikTokCode, tiktokLoginAvailable, tiktokLoginUrl } from "@/integrations/social/tiktok";
import { ProjectRepository } from "@/modules/projects/repository";
import type { CallbackQuery } from "./dto";
import { checkState, clearState, connectedPage, linkTestAccount, newState, parsePlatform, redirectUri, type LinkPlatform, type ResultPage } from "./oauth";
import { SocialRepository, toNewAccount, type NewAccount } from "./repository";

type Redirect = { redirect: string; cookies: string[] };

export class ConnectService {
  constructor(
    private social = new SocialRepository(),
    private projects = new ProjectRepository(),
  ) {}

  /** Which platforms can be connected here, and which accounts this user can use (names only). */
  status = async (me: Me) => {
    const test = env.testAccounts;
    return {
      available: {
        facebook: metaLoginAvailable("facebook") || !!test.facebook,
        instagram: metaLoginAvailable("instagram") || !!test.instagram,
        tiktok: tiktokLoginAvailable(),
      },
      canPublish: { facebook: env.publishAllow.has("facebook"), instagram: env.publishAllow.has("instagram"), tiktok: env.publishAllow.has("tiktok") },
      testMode: !!(test.facebook || test.instagram),
      accounts: await this.social.publicFor(me.user.id, me.workspace.id),
    };
  };

  /**
   * Opened in a popup. Sends the user to Facebook Login for Business (or TikTok Login Kit), or, in
   * development with test tokens in .env, links the test account directly.
   */
  start = async (name: string, useLogin: boolean, projectId: string | undefined, me: Me, signal: AbortSignal): Promise<Redirect | ResultPage> => {
    const platform = parsePlatform(name);
    if (projectId) await this.checkProject(me, projectId);
    const state = newState(platform, projectId);
    if (platform === "tiktok") return { redirect: tiktokLoginUrl(state.value, redirectUri(platform)), cookies: [state.cookie] };

    if (!useLogin && env.testAccounts[platform]) {
      const account = await linkTestAccount(platform, signal);
      if (account) return this.keep(me, platform, platform === "facebook" ? toNewAccount.facebook(account as never) : toNewAccount.instagram(account as never), projectId);
    }
    if (!metaLoginAvailable(platform)) throw new AppError("not_configured", `Connecting ${platform} isn't set up on this server (Meta app keys missing).`);
    return { redirect: loginUrl(platform, state.value, redirectUri(platform)), cookies: [state.cookie] };
  };

  /** Where the login sends the user back: verify state and session, swap the code for a token, keep the account. */
  finish = async (name: string, q: CallbackQuery, cookie: string | undefined, me: Me | undefined, signal: AbortSignal): Promise<ResultPage> => {
    const platform = parsePlatform(name);
    // Capped, since anyone can put text in this URL.
    if (q.error) throw new AppError("bad_request", (q.error_description ?? "The sign-in was cancelled.").slice(0, 160));
    const projectId = checkState(cookie, platform, q.state ?? null);
    if (!me) throw new AppError("unauthorized", "Your Relay session ended. Sign in again, then connect.");
    if (!q.code) throw new AppError("bad_request", "The sign-in didn't send back a code. Try again.");
    if (projectId) await this.checkProject(me, projectId);
    const account = await this.accountFor(platform, q.code, signal);
    const page = await this.keep(me, platform, account, projectId);
    return { ...page, cookies: [...page.cookies, clearState] };
  };

  /** Unlink the platform from this user's projects. */
  disconnect = async (name: string, me: Me) => {
    await this.social.unlink(me.user.id, me.workspace.id, parsePlatform(name));
    return { accounts: await this.social.publicFor(me.user.id, me.workspace.id) };
  };

  private keep = async (me: Me, platform: LinkPlatform, account: NewAccount, projectId?: string) => {
    const id = await this.social.upsert(me.user.id, account);
    if (projectId) await this.social.link(projectId, id, platform);
    return connectedPage(platform, await this.social.publicFor(me.user.id, me.workspace.id));
  };

  private checkProject = async (me: Me, projectId: string) => {
    if (!(await this.projects.get(me.workspace.id, projectId))) throw new AppError("not_found", "That project doesn't exist.");
  };

  private accountFor = async (platform: LinkPlatform, code: string, signal: AbortSignal): Promise<NewAccount> => {
    if (platform === "tiktok") return toNewAccount.tiktok(await exchangeTikTokCode(code, redirectUri(platform), signal));
    const userToken = await exchangeCode(code, redirectUri(platform), signal);
    return platform === "facebook" ? toNewAccount.facebook(await facebookPageFor(userToken, signal)) : toNewAccount.instagram(await instagramFor(userToken, signal));
  };
}
