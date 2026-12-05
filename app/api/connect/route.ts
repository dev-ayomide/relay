import { env } from "@/lib/env";
import { metaLoginAvailable } from "@/lib/social/meta";
import { publicAccounts, readAccounts } from "@/lib/security/session";

/**
 * GET /api/connect: which platforms can be connected here, and which accounts this visitor has
 * linked (names only; tokens never leave the encrypted cookie).
 */
export async function GET(req: Request) {
  const test = env.testAccounts;
  return Response.json(
    {
      available: {
        facebook: metaLoginAvailable("facebook") || !!test.facebook,
        instagram: metaLoginAvailable("instagram") || !!test.instagram,
        tiktok: false,
      },
      canPublish: { facebook: env.publishAllow.has("facebook"), instagram: env.publishAllow.has("instagram"), tiktok: false },
      testMode: !!(test.facebook || test.instagram),
      accounts: publicAccounts(readAccounts(req)),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
