import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { job, memory, metricSnapshot, project, projectAccount, signal, socialAccount, suggestion, watch, workspace } from "@/db/schema";
import { logger } from "@/config/logger";
import { AppError } from "@/http/errors";
import { normalizeHandle, profileTikToks, searchTikToks } from "@/integrations/sources/tiktok-scraper";
import { readLinked } from "@/modules/agent/tools/performance";
import { SocialRepository } from "@/modules/connect/repository";
import { PostRepository } from "@/modules/posts/repository";
import { jobRunner, type JobRow, type JobRunner } from "@/modules/schedule/runner";
import { formatAt, zoneOr } from "@/utils/time";
import { agentSuggestion, emptyDays, followUpDue, judge, loginsExpiring, postAboveNormal, savedDates, topicHits, versusNormal, watchedHits, type Raised, type SuggestWhen } from "./judge";

/** Hours after posting that a post is measured. */
export const MEASURE_AT = [2, 24, 72] as const;
/** Watched accounts read a day per project: each is a paid scrape. */
const MAX_WATCHES = 5;
/** Follow-ups waiting at once, per project, and how far ahead one may be set. */
export const MAX_FOLLOW_UPS = 5;
export const FOLLOW_UP_MAX_DAYS = 30;
/** The daily scan runs at this local hour. */
const SCAN_HOUR = 9;

const startOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const days = (n: number) => n * 86_400_000;

/**
 * Waking up: measures posts, runs the plain-code detectors, and judges what they raise. A model is
 * called only for signals that pass the judge, in the Suggest job (see modules/inbox).
 */
export class WakeService {
  constructor(
    private runner: JobRunner = jobRunner,
    private posts = new PostRepository(),
    private social = new SocialRepository(),
    private now = () => new Date(),
  ) {}

  /* ---------------- signals ---------------- */

  /** Saves what a detector noticed, then judges the project's waiting signals. */
  raise = async (projectId: string, raised: Raised[]) => {
    if (raised.length) {
      const now = this.now();
      await db()
        .insert(signal)
        .values(
          raised.map((r) => ({
            projectId,
            kind: r.kind,
            key: r.key,
            importance: r.importance,
            urgency: r.urgency,
            certainty: r.certainty,
            summary: r.summary,
            payload: r.payload ?? {},
            createdAt: now,
            expiresAt: new Date(now.getTime() + days(r.expiresInDays ?? 2)),
          })),
        );
    }
    return this.judgeProject(projectId);
  };

  /**
   * Judges the project's new and held signals. Locked per workspace, so two jobs at once can't both
   * send the third suggestion of the day.
   */
  judgeProject = async (projectId: string) => {
    const now = this.now();
    const sent = await db().transaction(async (tx) => {
      const [p] = await tx.select({ workspaceId: project.workspaceId }).from(project).where(eq(project.id, projectId));
      if (!p) return [];
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`judge:${p.workspaceId}`}))`);

      const waiting = await tx
        .select()
        .from(signal)
        .where(and(eq(signal.projectId, projectId), or(eq(signal.status, "new"), and(eq(signal.status, "held"), gt(signal.expiresAt, now)))));
      if (!waiting.length) return [];
      const [{ n: sentToday }] = await tx
        .select({ n: count() })
        .from(suggestion)
        .innerJoin(project, eq(project.id, suggestion.projectId))
        .where(and(eq(project.workspaceId, p.workspaceId), gte(suggestion.createdAt, startOfUtcDay(now))));
      const recent = await tx
        .select({ key: signal.key })
        .from(signal)
        .where(and(eq(signal.projectId, projectId), eq(signal.status, "suggested"), gte(signal.createdAt, new Date(now.getTime() - days(7)))));
      const dismissed = await tx
        .select({ kind: suggestion.kind, n: count() })
        .from(suggestion)
        .where(and(eq(suggestion.projectId, projectId), eq(suggestion.status, "dismissed"), gte(suggestion.answeredAt, new Date(now.getTime() - days(14)))))
        .groupBy(suggestion.kind);

      const verdicts = judge(waiting, { sentToday, recentKeys: new Set(recent.map((r) => r.key)), dismissed: new Map(dismissed.map((d) => [d.kind, d.n])) });
      const out: { suggestionId: string; workspaceId: string }[] = [];
      for (const v of verdicts) {
        const s = waiting.find((x) => x.id === v.id)!;
        if (v.to === "suggest") {
          await tx.update(signal).set({ status: "suggested", score: v.score, reason: null }).where(eq(signal.id, s.id));
          const [row] = await tx
            .insert(suggestion)
            .values({ projectId, signalId: s.id, kind: s.kind, example: s.kind === "example" ? 1 : 0, createdAt: now })
            .returning({ id: suggestion.id });
          out.push({ suggestionId: row.id, workspaceId: p.workspaceId });
        } else {
          await tx.update(signal).set({ status: v.to === "hold" ? "held" : "dropped", score: v.score, reason: v.reason }).where(eq(signal.id, s.id));
        }
      }
      return out;
    });
    // Queued after the transaction, so the Suggest job never starts before its row exists.
    for (const s of sent)
      await this.runner.enqueue({ kind: "suggest", runAt: this.now(), projectId, workspaceId: s.workspaceId, uniqueKey: `suggest:${s.suggestionId}`, payload: { suggestionId: s.suggestionId }, maxAttempts: 3 });
    if (sent.length) logger.info("Suggestions sent", { projectId, n: sent.length });
    return sent.map((s) => s.suggestionId);
  };

  /** Called by a demo control: a clearly marked example signal, judged like any other. */
  example = async (projectId: string) =>
    this.raise(projectId, [
      {
        kind: "example",
        key: `example:${this.now().toISOString()}`,
        importance: 0.9,
        urgency: 0.9,
        certainty: 1,
        summary: "Example: a post of yours has 3× your usual views after 24 hours. (This is a demo signal with made-up numbers, so judges can see a suggestion arrive.)",
        payload: { example: true, vsNormal: 3, hours: 24 },
        expiresInDays: 1,
      },
    ]);

  /* ---------------- measuring ---------------- */

  /** Queues the 2, 24 and 72 hour measurements of a post that went out. */
  queueMeasures = async (postId: string, projectId: string, postedAt: Date) => {
    for (const h of MEASURE_AT)
      await this.runner.enqueue({ kind: "measure", runAt: new Date(postedAt.getTime() + h * 3_600_000), projectId, uniqueKey: `measure:${postId}:${h}`, payload: { postId, hours: h }, maxAttempts: 3 });
  };

  /** The Measure job: reads the post's numbers with the user's login and compares them with the account's normal. */
  measure = async (job: JobRow, abort: AbortSignal): Promise<void> => {
    const p = await this.posts.get(String(job.payload.postId ?? ""));
    const hours = Number(job.payload.hours ?? 0);
    if (!p || !p.externalId) return;
    const accounts = await this.social.forProject(p.projectId);
    if (!accounts[p.platform]) return;
    const tiktok = accounts.tiktok;
    const data = await readLinked(
      p.platform,
      {
        accounts,
        freshTikTok: (s) => {
          if (!tiktok) throw new AppError("not_configured", "No TikTok account is linked.");
          return this.social.freshTikTok(tiktok.accountId, s);
        },
      },
      abort,
    );
    const target = data.posts.find((x) => x.id === p.externalId || x.id.endsWith(`_${p.externalId}`)) ?? data.posts.find((x) => x.caption.trim() === p.caption.trim());
    if (!target) {
      logger.warn("Measured post not found on the account", { post: p.id, platform: p.platform, hours });
      return;
    }
    const r = versusNormal(target, data.posts);
    await db()
      .insert(metricSnapshot)
      .values({ postId: p.id, projectId: p.projectId, hours, views: target.views ?? null, likes: target.likes, comments: target.comments, shares: target.shares, saves: target.saves ?? null, vsNormal: r.vsNormal ?? null })
      .onConflictDoNothing();
    const raised = postAboveNormal({ postId: p.id, platform: p.platform, title: p.caption.split("\n")[0].slice(0, 60), hours, vsNormal: r.vsNormal, value: r.value, normal: r.normal, by: r.by });
    if (raised) await this.raise(p.projectId, [raised]);
  };

  /* ---------------- the daily scan ---------------- */

  /** The Scan job: every detector for one project, then tomorrow's scan. */
  scan = async (job: JobRow, abort: AbortSignal): Promise<void> => {
    const projectId = job.projectId!;
    const [p] = await db().select({ studio: project.studio, timezone: workspace.timezone }).from(project).innerJoin(workspace, eq(workspace.id, project.workspaceId)).where(eq(project.id, projectId));
    if (!p) return;
    const now = this.now();
    const raised: Raised[] = [];

    const empty = emptyDays(p.studio.calendar ?? []);
    if (empty) raised.push(empty);

    const facts = await db()
      .select({ id: memory.id, text: memory.text })
      .from(memory)
      .where(and(eq(memory.projectId, projectId), isNull(memory.invalidAt), inArray(memory.kind, ["fact", "preference", "constraint"])))
      .orderBy(desc(memory.createdAt))
      .limit(200);
    raised.push(...savedDates(facts, now));

    const logins = await db()
      .select({ platform: socialAccount.platform, handle: socialAccount.handle, expiresAt: socialAccount.expiresAt })
      .from(projectAccount)
      .innerJoin(socialAccount, eq(socialAccount.id, projectAccount.socialAccountId))
      .where(eq(projectAccount.projectId, projectId));
    raised.push(...loginsExpiring(logins, now));

    await this.syncWatches(projectId);
    raised.push(...(await this.watched(projectId, now, abort)));
    await this.raise(projectId, raised);
    await this.queueScan(projectId, p.timezone, new Date(now.getTime() + days(1) - 3_600_000));
  };

  /**
   * Accounts to watch come from memory: a competitor or account the user named ("keep an eye on
   * @rival") is saved as an entity, and any @handle in one is watched on TikTok.
   */
  syncWatches = async (projectId: string) => {
    const entities = await db()
      .select({ text: memory.text })
      .from(memory)
      .where(and(eq(memory.projectId, projectId), isNull(memory.invalidAt), eq(memory.kind, "entity")))
      .orderBy(desc(memory.importance))
      .limit(50);
    const handles = [...new Set(entities.flatMap((e) => [...e.text.matchAll(/(?:^|[\s(])@([a-z0-9._]{2,24})\b/gi)].map((m) => m[1].toLowerCase().replace(/\.$/, ""))))].slice(0, MAX_WATCHES);
    if (handles.length) await db().insert(watch).values(handles.map((value) => ({ projectId, kind: "account" as const, platform: "tiktok", value }))).onConflictDoNothing();
    return handles;
  };

  /** "Watch the niche": recent posts of each watched TikTok account or topic, looking for a hit. */
  private async watched(projectId: string, now: Date, abort: AbortSignal): Promise<Raised[]> {
    const rows = await db()
      .select()
      .from(watch)
      .where(and(eq(watch.projectId, projectId), eq(watch.platform, "tiktok"), isNull(watch.stoppedAt)))
      .orderBy(sql`${watch.lastCheckedAt} asc nulls first`)
      .limit(MAX_WATCHES);
    const out: Raised[] = [];
    for (const w of rows) {
      try {
        const posts = w.kind === "account" ? await profileTikToks(w.value, { count: 12, signal: abort }) : await searchTikToks(w.value, { count: 20, signal: abort });
        const hits = w.kind === "account" ? watchedHits(w.value, posts, new Set(w.seen), now) : topicHits(w.value, posts, new Set(w.seen), now);
        out.push(...hits);
        const seen = [...new Set([...hits.map((h) => String(h.payload?.postId)), ...w.seen])].slice(0, 200);
        await db().update(watch).set({ lastCheckedAt: now, seen }).where(eq(watch.id, w.id));
      } catch (e) {
        logger.warn("Couldn't read a watched account", { watch: w.id, error: e instanceof Error ? e.message : String(e) });
      }
    }
    return out;
  }

  /* ---------------- what the agent asks for ---------------- */

  /** Accounts and topics being watched now. */
  watching = async (projectId: string) =>
    db()
      .select({ kind: watch.kind, platform: watch.platform, value: watch.value })
      .from(watch)
      .where(and(eq(watch.projectId, projectId), isNull(watch.stoppedAt)))
      .orderBy(asc(watch.createdAt));

  /** Starts watching an account or topic on TikTok. Refused past MAX_WATCHES, since each is a paid scrape a day. */
  startWatch = async (projectId: string, w: { kind: "account" | "topic"; value: string }) => {
    const value = watchValue(w.kind, w.value);
    const now = await this.watching(projectId);
    if (now.some((x) => x.kind === w.kind && x.value === value)) return { value, added: false as const, watching: now };
    if (now.length >= MAX_WATCHES) return { value, added: false as const, full: true, watching: now };
    await db()
      .insert(watch)
      .values({ projectId, kind: w.kind, platform: "tiktok", value })
      .onConflictDoUpdate({ target: [watch.projectId, watch.kind, watch.platform, watch.value], set: { stoppedAt: null } });
    return { value, added: true as const, watching: await this.watching(projectId) };
  };

  /** Stops watching. An account only named in memory gets a stopped row, so the scan doesn't add it back. */
  stopWatch = async (projectId: string, w: { kind: "account" | "topic"; value: string }) => {
    const value = watchValue(w.kind, w.value);
    const rows = await db()
      .update(watch)
      .set({ stoppedAt: this.now() })
      .where(and(eq(watch.projectId, projectId), eq(watch.kind, w.kind), eq(watch.platform, "tiktok"), eq(watch.value, value), isNull(watch.stoppedAt)))
      .returning({ id: watch.id });
    if (!rows.length) await db().insert(watch).values({ projectId, kind: w.kind, platform: "tiktok", value, stoppedAt: this.now() }).onConflictDoNothing();
    return { value, stopped: rows.length > 0, watching: await this.watching(projectId) };
  };

  /** Follow-ups the agent set that haven't come due. */
  followUps = async (projectId: string) => {
    const rows = await db()
      .select({ key: job.uniqueKey, runAt: job.runAt, payload: job.payload })
      .from(job)
      .where(and(eq(job.projectId, projectId), eq(job.kind, "follow_up"), eq(job.status, "queued")))
      .orderBy(asc(job.runAt));
    return rows.map((r) => ({ id: String(r.key).replace(/^follow_up:/, ""), note: String(r.payload.note ?? ""), at: r.runAt.toISOString() }));
  };

  /** "Check this again on Thursday": a job that raises a follow-up signal when it's due, in the chat it came from. */
  setFollowUp = async (projectId: string, o: { note: string; at: Date; threadId?: string; timezone: string }) => {
    const now = this.now();
    if (o.at.getTime() < now.getTime() + 10 * 60_000) throw new AppError("bad_request", "A follow-up needs a time at least 10 minutes from now.");
    if (o.at.getTime() > now.getTime() + days(FOLLOW_UP_MAX_DAYS)) throw new AppError("bad_request", `A follow-up can be at most ${FOLLOW_UP_MAX_DAYS} days ahead.`);
    if ((await this.followUps(projectId)).length >= MAX_FOLLOW_UPS) throw new AppError("bad_request", `${MAX_FOLLOW_UPS} follow-ups are already waiting. Cancel one first.`);
    const id = randomUUID().slice(0, 8);
    await this.runner.enqueue({ kind: "follow_up", runAt: o.at, projectId, uniqueKey: `follow_up:${id}`, payload: { note: o.note, threadId: o.threadId, setOn: formatAt(now, o.timezone) }, maxAttempts: 3 });
    return { id, at: o.at.toISOString() };
  };

  /** Cancels a waiting follow-up of this project. */
  cancelFollowUp = async (projectId: string, id: string) => {
    const mine = (await this.followUps(projectId)).some((f) => f.id === id);
    return mine && this.runner.cancel(`follow_up:${id}`);
  };

  /** The Follow-up job: raises its signal, which the judge treats like any other. */
  followUp = async (j: JobRow): Promise<void> => {
    if (!j.projectId) return;
    const p = j.payload as { note?: string; threadId?: string; setOn?: string };
    await this.raise(j.projectId, [followUpDue({ jobId: j.id, note: String(p.note ?? ""), setOn: String(p.setOn ?? "an earlier day"), threadId: p.threadId })]);
  };

  /** A proposal from the agent's suggest tool: judged, and if it passes, prepared in a new chat. */
  suggestFromAgent = async (projectId: string, o: { title: string; why: string; when: SuggestWhen }) => {
    const raised = agentSuggestion(o);
    const sent = await this.raise(projectId, [raised]);
    if (sent.length) return { status: "queued" as const };
    const [row] = await db()
      .select({ status: signal.status, reason: signal.reason })
      .from(signal)
      .where(and(eq(signal.projectId, projectId), eq(signal.key, raised.key)))
      .orderBy(desc(signal.createdAt))
      .limit(1);
    return row?.status === "held" ? { status: "waiting" as const, reason: row.reason ?? undefined } : { status: "dropped" as const, reason: row?.reason ?? undefined };
  };

  /** The next scan for a project at 9:00 its owner's time, after `after`. Idempotent: one waits per project. */
  queueScan = async (projectId: string, timezone: string, after = this.now()) => {
    const runAt = nextLocalHour(after, timezone, SCAN_HOUR);
    await this.runner.enqueue({ kind: "scan", runAt, projectId, uniqueKey: `scan:${projectId}:${runAt.toISOString().slice(0, 13)}`, payload: {} });
  };

  /** At boot: every project has its next scan queued. */
  ensureScans = async () => {
    const rows = await db().select({ id: project.id, timezone: workspace.timezone }).from(project).innerJoin(workspace, eq(workspace.id, project.workspaceId));
    for (const r of rows) await this.queueScan(r.id, r.timezone);
    return rows.length;
  };
}

/** A watch's stored value: a handle without @ (or from a profile link), or a topic without #. */
export function watchValue(kind: "account" | "topic", raw: string) {
  const v = kind === "account" ? normalizeHandle(raw).toLowerCase() : raw.trim().replace(/^#/, "").replace(/\s+/g, " ").toLowerCase();
  if (!v || v.length > 60) throw new AppError("bad_request", kind === "account" ? "That isn't a TikTok handle." : "Give a topic of a few words.");
  return v;
}

/** The first moment after `after` when it's `hour`:00 in that time zone. */
export function nextLocalHour(after: Date, tz: string, hour: number) {
  const zone = zoneOr(tz);
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "numeric", hourCycle: "h23" });
  // Step through the next 48 hours in quarter hours (some zones are offset by :30 or :45); the first that reads `hour`:00 locally wins.
  const STEP = 15 * 60_000;
  const start = new Date(Math.ceil((after.getTime() + 1) / STEP) * STEP);
  for (let i = 0; i < 48 * 4; i++) {
    const t = new Date(start.getTime() + i * STEP);
    const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, x.value]));
    if (Number(p.hour) === hour && Number(p.minute) === 0) return t;
  }
  return new Date(after.getTime() + days(1));
}

export const wakeService = new WakeService();
