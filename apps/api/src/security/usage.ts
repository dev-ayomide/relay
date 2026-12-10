import { AppError } from "@/http/errors";

/**
 * Per-user caps on work that costs money (agent runs, uploads, site reads), counted in memory: the
 * API runs on one machine, and a restart only happens on deploy. Keyed by the signed-in user, which
 * a caller can't fake, unlike a cookie or a forwarded IP. Provider-side spend caps are still the
 * real ceiling.
 */

const BURST = { windowMs: 60_000, max: 12 };
/** Runs a day. Judges share the owner's provider credits; the owner tests a lot more. */
export const DAILY = { judge: 80, owner: 400 } as const;

const today = () => new Date().toISOString().slice(0, 10);

export class Usage {
  private recent = new Map<string, number[]>();
  private daily = new Map<string, { d: string; n: number }>();

  constructor(private now = () => Date.now(), private day = today) {}

  /** Counts one unit of work for this user. Throws `rate_limited` over either cap. */
  take(userId: string, role: keyof typeof DAILY) {
    const now = this.now();
    const hits = (this.recent.get(userId) ?? []).filter((t) => now - t < BURST.windowMs);
    if (hits.length >= BURST.max) throw new AppError("rate_limited", "That's a lot of requests at once. Give it a minute.", { retryable: true });
    const d = this.day();
    const used = this.daily.get(userId);
    const n = used?.d === d ? used.n : 0;
    if (n >= DAILY[role]) throw new AppError("rate_limited", "You've hit today's limit for this demo. It resets at midnight UTC.");
    this.recent.set(userId, [...hits, now]);
    this.daily.set(userId, { d, n: n + 1 });
  }
}

export const usage = new Usage();
