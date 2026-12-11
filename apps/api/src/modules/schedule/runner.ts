import { randomBytes } from "node:crypto";
import { and, eq, inArray, lt, lte, min, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { job, project, run } from "@/db/schema";
import { logger } from "@/config/logger";
import { errorDetails } from "@/http/errors";

export type JobRow = typeof job.$inferSelect;

/** Thrown by a handler to try again later without counting it as a failure (e.g. the budget is used up). */
export class Later extends Error {
  constructor(
    readonly at: Date,
    reason: string,
  ) {
    super(reason);
  }
}

export type Handler = {
  run: (job: JobRow, signal: AbortSignal) => Promise<void>;
  /** Calls a model, so it counts against the workspace's daily background budget. */
  usesModel?: boolean;
  /** Told once a job has used up its attempts, so the user can hear about it. */
  failed?: (job: JobRow, error: string) => Promise<void>;
};

export type NewJob = {
  kind: string;
  runAt: Date;
  workspaceId?: string | null;
  projectId?: string | null;
  uniqueKey?: string;
  payload?: Record<string, unknown>;
  maxAttempts?: number;
};

/** How long a claim lasts before another process may take the job over. Renewed while it runs. */
const LEASE_MS = 3 * 60_000;
/** The longest the timer sleeps: an hourly check catches anything a missed wake-up left behind. */
const SAFETY_MS = 60 * 60_000;
/** Jobs run at once in this process. */
const PARALLEL = 3;
/** Background runs that call a model, per workspace per UTC day. Chat doesn't count. */
export const DAILY_BACKGROUND_RUNS = Number(process.env.BACKGROUND_DAILY_RUNS ?? 20);

/** 1, 4, 16, 64 minutes… capped at 6 hours. */
export const backoff = (attempts: number) => Math.min(60_000 * 4 ** Math.max(0, attempts - 1), 6 * 3_600_000);

const nextUtcMidnight = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));

/**
 * Runs due jobs. No polling: one timer is set for the earliest due job and re-set whenever an
 * earlier one is queued. Claims use `FOR UPDATE SKIP LOCKED` and a lease, so a job runs once even
 * if two processes overlap during a deploy, and a job cut off by a restart is taken up again once
 * its lease passes.
 */
export class JobRunner {
  private handlers = new Map<string, Handler>();
  private timer: NodeJS.Timeout | undefined;
  private wakeAt = Infinity;
  private active = new Map<string, Promise<void>>();
  private controller = new AbortController();
  private stopped = true;
  private ticking: Promise<void> | undefined;
  /** Identifies this process in logs. */
  readonly id = randomBytes(3).toString("hex");

  constructor(private now = () => new Date()) {}

  register(kind: string, handler: Handler) {
    this.handlers.set(kind, handler);
    return this;
  }

  start() {
    this.stopped = false;
    this.controller = new AbortController();
    void this.tick();
  }

  /** Stops claiming, lets running jobs finish up to `maxMs`, then aborts them. */
  async stop(maxMs = 60_000) {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.wakeAt = Infinity;
    const running = [...this.active.values()];
    const timeout = new Promise<void>((r) => setTimeout(r, maxMs).unref());
    await Promise.race([Promise.all(running), timeout]);
    this.controller.abort();
    await Promise.race([Promise.all([...this.active.values()]), new Promise((r) => setTimeout(r, 5_000).unref())]);
  }

  /** Queues a job. A job with the same `uniqueKey` already queued is kept, and this one is dropped. */
  async enqueue(j: NewJob) {
    const [row] = await db()
      .insert(job)
      .values({ kind: j.kind, runAt: j.runAt, workspaceId: j.workspaceId ?? null, projectId: j.projectId ?? null, uniqueKey: j.uniqueKey, payload: j.payload ?? {}, maxAttempts: j.maxAttempts ?? 5 })
      .onConflictDoNothing({ target: job.uniqueKey, where: sql`${job.status} in ('queued', 'running')` })
      .returning();
    this.wake(j.runAt);
    return row as JobRow | undefined;
  }

  /** Cancels a queued job. Returns false when it has already started or finished. */
  async cancel(uniqueKey: string) {
    const rows = await db()
      .update(job)
      .set({ status: "cancelled", finishedAt: this.now() })
      .where(and(eq(job.uniqueKey, uniqueKey), eq(job.status, "queued")))
      .returning({ id: job.id });
    return rows.length > 0;
  }

  /** Moves a queued job to now. Returns false when it isn't waiting. */
  async runNow(uniqueKey: string) {
    const rows = await db()
      .update(job)
      .set({ runAt: this.now() })
      .where(and(eq(job.uniqueKey, uniqueKey), eq(job.status, "queued")))
      .returning({ id: job.id });
    if (rows.length) this.wake(this.now());
    return rows.length > 0;
  }

  /** Sets the timer earlier if `at` is sooner than the next planned wake-up. */
  wake(at: Date) {
    if (this.stopped) return;
    const t = Math.max(at.getTime(), this.now().getTime());
    if (t >= this.wakeAt) return;
    this.arm(t);
  }

  private arm(t: number) {
    clearTimeout(this.timer);
    this.wakeAt = t;
    const delay = Math.min(Math.max(0, t - this.now().getTime()), SAFETY_MS);
    this.timer = setTimeout(() => void this.tick(), delay);
    this.timer.unref();
  }

  /** Claims and starts due jobs until none are left or the parallel limit is reached, then re-arms. */
  tick = async (): Promise<void> => {
    if (this.ticking) return this.ticking;
    this.ticking = (async () => {
      this.wakeAt = Infinity;
      try {
        while (!this.stopped && this.active.size < PARALLEL) {
          const claimed = await this.claim();
          if (!claimed) break;
          const p = this.execute(claimed).finally(() => {
            this.active.delete(claimed.id);
            void this.tick();
          });
          this.active.set(claimed.id, p);
        }
        if (!this.stopped) await this.rearm();
      } catch (error) {
        logger.error("Job runner tick failed", { error: errorDetails(error) });
        if (!this.stopped) this.arm(this.now().getTime() + 60_000);
      }
    })().finally(() => (this.ticking = undefined));
    return this.ticking;
  };

  /** Waits for every running job, for tests. */
  idle = async () => {
    while (this.ticking || this.active.size) {
      await this.ticking;
      await Promise.all([...this.active.values()]);
    }
  };

  private async rearm() {
    const [row] = await db()
      .select({ queued: min(job.runAt), lease: sql<Date | null>`min(${job.lockedUntil}) filter (where ${job.status} = 'running')` })
      .from(job)
      .where(inArray(job.status, ["queued", "running"]));
    const times = [row?.queued, row?.lease].filter((d): d is Date => !!d).map((d) => new Date(d).getTime());
    this.arm(times.length ? Math.min(...times) : this.now().getTime() + SAFETY_MS);
  }

  /** Takes one due job: queued and due, or running with a lapsed lease. */
  private async claim(): Promise<JobRow | undefined> {
    const now = this.now();
    const kinds = [...this.handlers.keys()];
    if (!kinds.length) return undefined;
    return db().transaction(async (tx) => {
      const [due] = await tx
        .select({ id: job.id })
        .from(job)
        .where(and(inArray(job.kind, kinds), or(and(eq(job.status, "queued"), lte(job.runAt, now)), and(eq(job.status, "running"), lt(job.lockedUntil, now)))))
        .orderBy(job.runAt)
        .limit(1)
        .for("update", { skipLocked: true });
      if (!due) return undefined;
      const [row] = await tx
        .update(job)
        .set({ status: "running", attempts: sql`${job.attempts} + 1`, lockedUntil: new Date(now.getTime() + LEASE_MS) })
        .where(eq(job.id, due.id))
        .returning();
      return row;
    });
  }

  private async execute(j: JobRow) {
    const handler = this.handlers.get(j.kind)!;
    const renew = setInterval(() => {
      void db()
        .update(job)
        .set({ lockedUntil: new Date(this.now().getTime() + LEASE_MS) })
        .where(and(eq(job.id, j.id), eq(job.status, "running")))
        .catch(() => {});
    }, LEASE_MS / 3);
    renew.unref();
    try {
      if (handler.usesModel && j.workspaceId && (await this.usedToday(j.workspaceId)) >= DAILY_BACKGROUND_RUNS)
        throw new Later(nextUtcMidnight(this.now()), "Today's background budget is used up.");
      await handler.run(j, this.controller.signal);
      await db().update(job).set({ status: "done", lockedUntil: null, lastError: null, finishedAt: this.now() }).where(eq(job.id, j.id));
    } catch (error) {
      if (error instanceof Later) {
        // Not a failure: give the attempt back.
        await db()
          .update(job)
          .set({ status: "queued", runAt: error.at, lockedUntil: null, attempts: sql`greatest(${job.attempts} - 1, 0)`, lastError: error.message })
          .where(eq(job.id, j.id));
        logger.info("Job postponed", { kind: j.kind, job: j.id, until: error.at.toISOString(), reason: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (j.attempts >= j.maxAttempts) {
        await db().update(job).set({ status: "failed", lockedUntil: null, lastError: message, finishedAt: this.now() }).where(eq(job.id, j.id));
        logger.error("Job failed for good", { kind: j.kind, job: j.id, attempts: j.attempts, error: errorDetails(error) });
        if (handler.failed) await handler.failed(j, message).catch((e) => logger.error("Telling the user about a failed job failed", { error: errorDetails(e) }));
      } else {
        const at = new Date(this.now().getTime() + backoff(j.attempts));
        await db().update(job).set({ status: "queued", runAt: at, lockedUntil: null, lastError: message }).where(eq(job.id, j.id));
        logger.warn("Job will retry", { kind: j.kind, job: j.id, attempts: j.attempts, at: at.toISOString(), error: errorDetails(error) });
      }
    } finally {
      clearInterval(renew);
    }
  }

  /** Background runs that called a model today (UTC) in this workspace. */
  async usedToday(workspaceId: string) {
    const now = this.now();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const [row] = await db()
      .select({ n: sql<number>`count(*)::int` })
      .from(run)
      .innerJoin(project, eq(project.id, run.projectId))
      .where(and(eq(project.workspaceId, workspaceId), inArray(run.trigger, ["schedule", "signal"]), sql`${run.startedAt} >= ${start}`));
    return row?.n ?? 0;
  }
}

export const jobRunner = new JobRunner();
