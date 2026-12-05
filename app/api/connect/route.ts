import { env } from "@/lib/env";
import { metaLoginAvailable } from "@/lib/social/meta";
import { freshTikTok, tiktokLoginAvailable } from "@/lib/social/tiktok";
import { accountsCookie, publicAccounts, readAccounts } from "@/lib/security/session";

/**
 * GET /api/connect: which platforms can be connected here, and which accounts this visitor has
 * linked (names only; tokens never leave the encrypted cookie). TikTok's day-long access token is
 * refreshed here when it has expired, so posting later finds a working one.
 */
export async function GET(req: Request) {
  const test = env.testAccounts;
  const accounts = readAccounts(req);
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (accounts.tiktok) {
    const fresh = await freshTikTok(accounts.tiktok, req.signal).catch(() => null);
    if (!fresh) delete accounts.tiktok; // refresh token revoked or expired: show it as unlinked
    else if (fresh.refreshed) accounts.tiktok = fresh.account;
    if (!fresh || fresh.refreshed) headers.append("Set-Cookie", accountsCookie(accounts));
  }
  return Response.json(
    {
      available: {
        facebook: metaLoginAvailable("facebook") || !!test.facebook,
        instagram: metaLoginAvailable("instagram") || !!test.instagram,
        tiktok: tiktokLoginAvailable(),
      },
      canPublish: { facebook: env.publishAllow.has("facebook"), instagram: env.publishAllow.has("instagram"), tiktok: env.publishAllow.has("tiktok") },
      testMode: !!(test.facebook || test.instagram),
      accounts: publicAccounts(accounts),
    },
    { headers },
  );
}
