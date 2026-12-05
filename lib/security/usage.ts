import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { RelayError } from "@/lib/errors";

/**
 * Per-visitor daily cap without a database: a signed cookie holding today's count. Clearing cookies
 * resets it, so a small in-memory per-IP window backs it up (per server instance). Neither is a
 * hard guarantee; provider-side spend caps are the real ceiling.
 */

const COOKIE = "relay_usage";
const DAILY_RUNS = 80;
const BURST = { windowMs: 60_000, max: 12 };

type Usage = { d: string; n: number };

const today = () => new Date().toISOString().slice(0, 10);
/** In production a missing secret is a misconfiguration: fail closed rather than sign with a known key. */
function secret() {
  if (env.usageSecret) return env.usageSecret;
  if (env.isProd) throw new RelayError("not_configured", "This server is missing APPROVAL_SECRET.", { retryable: false });
  return "dev-only-secret";
}
const sign = (payload: string) => createHmac("sha256", secret()).update(payload).digest("base64url");

function read(cookieHeader: string | null): Usage {
  const raw = cookieHeader?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw) return { d: today(), n: 0 };
  const [payload, sig] = raw.split(".");
  if (!payload || !sig) return { d: today(), n: 0 };
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { d: today(), n: 0 };
  try {
    const u = JSON.parse(Buffer.from(payload, "base64url").toString()) as Usage;
    return u.d === today() && Number.isInteger(u.n) ? u : { d: today(), n: 0 };
  } catch {
    return { d: today(), n: 0 };
  }
}

const recent = new Map<string, number[]>();

/** Count one agent run. Throws `rate_limited` over the cap; returns the Set-Cookie value to send. */
export function takeRun(req: Request): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const now = Date.now();
  const hits = (recent.get(ip) ?? []).filter((t) => now - t < BURST.windowMs);
  if (hits.length >= BURST.max) throw new RelayError("rate_limited", "That's a lot of requests at once. Give it a minute.", { retryable: true });
  hits.push(now);
  recent.set(ip, hits);
  if (recent.size > 5_000) recent.clear(); // keep memory bounded on a long-lived instance

  const u = read(req.headers.get("cookie"));
  if (u.n >= DAILY_RUNS) throw new RelayError("rate_limited", "You've hit today's limit for this demo. It resets at midnight UTC.", { retryable: false });
  const payload = Buffer.from(JSON.stringify({ d: u.d, n: u.n + 1 } satisfies Usage)).toString("base64url");
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${COOKIE}=${payload}.${sign(payload)}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=172800${secure}`;
}
