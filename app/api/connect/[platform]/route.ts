import { env } from "@/lib/env";
import { errorResponse, RelayError } from "@/lib/errors";
import { accountsCookie, publicAccounts, readAccounts } from "@/lib/security/session";
import { linkTestAccount, newState, parsePlatform, redirectUri, resultPage, withAccount } from "@/lib/social/connect";
import { loginUrl, metaLoginAvailable } from "@/lib/social/meta";
import { tiktokLoginUrl } from "@/lib/social/tiktok";

/**
 * GET /api/connect/:platform: opened in a popup. Sends the visitor to Facebook Login for Business
 * (or TikTok Login Kit),
 * or, in development with test tokens in .env, links the test account directly.
 */
export async function GET(req: Request, { params }: { params: Promise<{ platform: string }> }) {
  let platform: ReturnType<typeof parsePlatform> | null = null;
  try {
    platform = parsePlatform((await params).platform);
    if (platform === "tiktok") {
      const state = newState(platform);
      return new Response(null, { status: 302, headers: { Location: tiktokLoginUrl(state.value, redirectUri(platform)), "Set-Cookie": state.cookie, "Cache-Control": "no-store" } });
    }
    const useLogin = new URL(req.url).searchParams.get("login") === "1";

    if (!useLogin && env.testAccounts[platform]) {
      const account = await linkTestAccount(platform, req.signal);
      if (account) return resultPage(req, platform, { ok: true, accounts: withAccount(req, platform, account) });
    }
    if (!metaLoginAvailable(platform)) return resultPage(req, platform, { ok: false, error: new RelayError("not_configured", `Connecting ${platform} isn't set up on this server (Meta app keys missing).`, { retryable: false }) });

    const state = newState(platform);
    return new Response(null, { status: 302, headers: { Location: loginUrl(platform, state.value, redirectUri(platform)), "Set-Cookie": state.cookie, "Cache-Control": "no-store" } });
  } catch (e) {
    return resultPage(req, platform, { ok: false, error: e });
  }
}

/** DELETE /api/connect/:platform: forget this visitor's token for the platform. */
export async function DELETE(req: Request, { params }: { params: Promise<{ platform: string }> }) {
  try {
    const platform = parsePlatform((await params).platform);
    const accounts = { ...readAccounts(req) };
    delete accounts[platform];
    return Response.json({ accounts: publicAccounts(accounts) }, { headers: { "Set-Cookie": accountsCookie(accounts) } });
  } catch (e) {
    return errorResponse(e);
  }
}
