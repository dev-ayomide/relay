import "server-only";
import type { TikTokAccount } from "@/lib/social/tiktok";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "@/lib/env";
import { RelayError } from "@/lib/errors";

/**
 * The visitor's linked social accounts, kept in an encrypted httpOnly cookie (AES-256-GCM, key
 * derived from SESSION_SECRET). No database: the browser carries it, page scripts can't read it,
 * and it can't be read or altered without the secret.
 */

export type LinkedAccounts = {
  facebook?: { pageId: string; name: string; token: string };
  instagram?: { userId: string; username: string; token: string };
  tiktok?: TikTokAccount;
};

export const ACCOUNTS_COOKIE = "relay_accounts";
const MAX_AGE = 60 * 60 * 24 * 60; // 60 days, like Meta's long-lived tokens

function key() {
  if (!env.sessionSecret) throw new RelayError("not_configured", "Account linking isn't set up on this server (no SESSION_SECRET).", { retryable: false });
  return createHash("sha256").update(env.sessionSecret).digest();
}

export function seal(data: LinkedAccounts): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

/** Anything unreadable (tampered, old key, garbage) is treated as "no accounts", never an error. */
export function unseal(value: string | undefined | null): LinkedAccounts {
  if (!value) return {};
  try {
    const raw = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    const data = JSON.parse(text) as LinkedAccounts;
    return data && typeof data === "object" ? data : {};
  } catch {
    return {};
  }
}

export function readAccounts(req: Request): LinkedAccounts {
  const raw = req.headers
    .get("cookie")
    ?.split(/;\s*/)
    .find((c) => c.startsWith(`${ACCOUNTS_COOKIE}=`))
    ?.slice(ACCOUNTS_COOKIE.length + 1);
  return unseal(raw);
}

export function accountsCookie(data: LinkedAccounts): string {
  const secure = env.isProd ? "; Secure" : "";
  const empty = !data.facebook && !data.instagram;
  return empty
    ? `${ACCOUNTS_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
    : `${ACCOUNTS_COOKIE}=${seal(data)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${secure}`;
}

/** What the browser may know about linked accounts: names and handles, never tokens. */
export function publicAccounts(a: LinkedAccounts) {
  return {
    facebook: a.facebook ? { name: a.facebook.name, id: a.facebook.pageId } : undefined,
    instagram: a.instagram ? { username: a.instagram.username, id: a.instagram.userId } : undefined,
    tiktok: a.tiktok ? { name: a.tiktok.name, id: a.tiktok.openId } : undefined,
  };
}
export type PublicAccounts = ReturnType<typeof publicAccounts>;
