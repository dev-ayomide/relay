import { and, eq, inArray, isNull, lt, notExists, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { job, projectAccount, researchSnapshot, session, signal, socialAccount, suggestion } from "@/db/schema";
import { logger } from "@/config/logger";
import { env } from "@/config/env";
import { AppError } from "@/http/errors";
import { metaTokenInfo } from "@/integrations/social/meta";
import { SocialRepository } from "@/modules/connect/repository";
import { decrypt } from "@/security/crypto";
import { loginBroken } from "@/modules/wake/judge";
import { wakeService, type WakeService } from "@/modules/wake/service";
import { jobRunner, type JobRunner } from "./runner";

/** Housekeeping runs once a day at this UTC hour, a quiet time for most users. */
export const HOUSEKEEPING_HOUR_UTC = 3;
/** Finished jobs, expired research and old signals are kept this long, for looking back at what happened. */
export const KEEP_DAYS = 30;

const DAY = 86_400_000;

type Providers = {
  /** Refreshes a TikTok login if its access token has run out, saving the new tokens. */
  freshTikTok: (accountId: string, signal?: AbortSignal) => Promise<unknown>;
  /** null when this server has no Meta app to ask with. */
  metaTokenInfo: ((token: string, signal?: AbortSignal) => Promise<{ valid: boolean; expiresAt: Date | null }>) | null;
};

/**
 * The daily Housekeeping job: keeps logins alive and clears data nobody needs any more.
 * Uses no model, so it doesn't count against the background budget.
 */
export class Housekeeping {
  constructor(
    private runner: JobRunner = jobRunner,
    private wake: Pick<WakeService, "raise"> = wakeService,
    private providers: Providers = { freshTikTok: new SocialRepository().freshTikTok, metaTokenInfo: env.meta.appId && env.meta.appSecret ? metaTokenInfo : null },
    private now = () => new Date(),
  ) {}

  run = async (job: { uniqueKey: string | null }, abort?: AbortSignal) => {
    // The next one is queued first, so a failure today doesn't stop tomorrow's. It's the slot after
    // this run's own, so the two keys differ even when this one ran early or late.
    const slot = job.uniqueKey?.match(/\d{4}-\d{2}-\d{2}$/)?.[0];
    const now = this.now();
    await this.queueNext(slot && new Date(`${slot}T0${HOUSEKEEPING_HOUR_UTC}:00:00Z`) > now ? new Date(`${slot}T0${HOUSEKEEPING_HOUR_UTC}:00:00Z`) : now);
    const logins = await this.logins(abort);
    const cleared = await this.clear();
    logger.info("Housekeeping done", { ...logins, ...cleared });
  };

  /**
   * TikTok: refresh tokens last a year and each refresh renews it, so refreshing an unused login
   * keeps it alive. Meta: read when each token expires, so the daily scan warns a week ahead.
   * A login that already stopped working tells the user once a week, in each project using it.
   */
  logins = async (abort?: AbortSignal) => {
    const now = this.now();
    const rows = await db().select().from(socialAccount);
    let refreshed = 0;
    let checked = 0;
    const broken: { id: string; platform: string; handle: string }[] = [];
    for (const r of rows) {
      if (abort?.aborted) break;
      try {
        if (r.platform === "tiktok") {
          if (!r.refreshEnc || (r.expiresAt && r.expiresAt > now)) continue;
          await this.providers.freshTikTok(r.id, abort);
          refreshed++;
        } else {
          if (!this.providers.metaTokenInfo) continue;
          const info = await this.providers.metaTokenInfo(decrypt(r.tokenEnc), abort);
          checked++;
          if (!info.valid) {
            broken.push(r);
            continue;
          }
          await db().update(socialAccount).set({ expiresAt: info.expiresAt }).where(eq(socialAccount.id, r.id));
        }
      } catch (e) {
        // A refused login is broken; a timeout or rate limit is tried again tomorrow.
        if (e instanceof AppError && (e.code === "not_configured" || !e.retryable)) broken.push(r);
        else logger.warn("Checking a login failed, trying tomorrow", { platform: r.platform, error: e instanceof Error ? e.message : String(e) });
      }
    }
    for (const b of broken) {
      const projects = await db().select({ id: projectAccount.projectId }).from(projectAccount).where(eq(projectAccount.socialAccountId, b.id));
      for (const p of projects) await this.wake.raise(p.id, [loginBroken(b)]);
    }
    return { refreshed, checked, broken: broken.length };
  };

  /** Deletes what has run its course. Signals a suggestion came from stay, so dismissals keep counting. */
  clear = async () => {
    const now = this.now();
    const old = new Date(now.getTime() - KEEP_DAYS * DAY);
    const sessions = await db().delete(session).where(lt(session.expiresAt, now)).returning({ id: session.id });
    const research = await db().delete(researchSnapshot).where(lt(researchSnapshot.expiresAt, old)).returning({ id: researchSnapshot.id });
    const jobs = await db()
      .delete(job)
      .where(and(inArray(job.status, ["done", "failed", "cancelled"]), lt(job.finishedAt, old)))
      .returning({ id: job.id });
    const signals = await db()
      .delete(signal)
      .where(
        and(
          or(lt(signal.expiresAt, old), and(isNull(signal.expiresAt), lt(signal.createdAt, old))),
          notExists(db().select({ one: sql`1` }).from(suggestion).where(eq(suggestion.signalId, signal.id))),
        ),
      )
      .returning({ id: signal.id });
    return { sessions: sessions.length, research: research.length, jobs: jobs.length, signals: signals.length };
  };

  /** The first run after `after`: tomorrow, or today if it's before the hour. Idempotent: one waits per day. */
  queueNext = async (after = this.now()) => {
    const runAt = new Date(Date.UTC(after.getUTCFullYear(), after.getUTCMonth(), after.getUTCDate(), HOUSEKEEPING_HOUR_UTC));
    if (runAt <= after) runAt.setUTCDate(runAt.getUTCDate() + 1);
    await this.runner.enqueue({ kind: "housekeeping", runAt, uniqueKey: `housekeeping:${runAt.toISOString().slice(0, 10)}`, payload: {}, maxAttempts: 3 });
    return runAt;
  };
}

export const housekeeping = new Housekeeping();
