import { RelayError } from "@/lib/errors";
import { checkState, clearState, parsePlatform, redirectUri, resultPage, withAccount } from "@/lib/social/connect";
import { exchangeCode, facebookPageFor, instagramFor } from "@/lib/social/meta";
import { exchangeTikTokCode } from "@/lib/social/tiktok";

/**
 * GET /api/connect/:platform/callback: where Facebook Login (or TikTok Login Kit) sends the visitor back.
 * Verifies state, swaps the code for a long-lived token, finds the Page / Instagram account,
 * and stores it in the encrypted cookie.
 */
export async function GET(req: Request, { params }: { params: Promise<{ platform: string }> }) {
  let platform: ReturnType<typeof parsePlatform> | null = null;
  try {
    platform = parsePlatform((await params).platform);
    const q = new URL(req.url).searchParams;
    // Facebook's own reason, shown as plain text; capped since anyone can put text in this URL.
    if (q.get("error")) throw new RelayError("bad_request", (q.get("error_description") ?? "The sign-in was cancelled.").slice(0, 160), { retryable: false });
    checkState(req, platform, q.get("state"));
    const code = q.get("code");
    if (!code) throw new RelayError("bad_request", "The sign-in didn't send back a code. Try again.", { retryable: false });

    if (platform === "tiktok") {
      const account = await exchangeTikTokCode(code, redirectUri(platform), req.signal);
      return resultPage(req, platform, { ok: true, accounts: withAccount(req, platform, account) }, [clearState]);
    }

    const userToken = await exchangeCode(code, redirectUri(platform), req.signal);
    const account = platform === "facebook" ? await facebookPageFor(userToken, req.signal) : await instagramFor(userToken, req.signal);
    return resultPage(req, platform, { ok: true, accounts: withAccount(req, platform, account) }, [clearState]);
  } catch (e) {
    return resultPage(req, platform, { ok: false, error: e }, [clearState]);
  }
}
