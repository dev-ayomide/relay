import { randomBytes } from "node:crypto";
import type { PlanItem, ScheduledPost } from "@relay/shared/schemas";
import type { Me } from "@relay/shared/workspace";
import { env } from "@/config/env";
import { logger } from "@/config/logger";
import { AppError, errorDetails } from "@/http/errors";
import { SocialRepository } from "@/modules/connect/repository";
import { tellUser } from "@/modules/inbox/notify";
import { ProjectRepository } from "@/modules/projects/repository";
import { jobRunner, type JobRow, type JobRunner } from "@/modules/schedule/runner";
import { calendarSlot, formatAt } from "@/utils/time";
import { PostRepository, type PostRow } from "./repository";
import { MaybePosted, PLATFORM_NAME, sendPost, whetherPosted, type Platform } from "./send";

/** The earliest a post can be scheduled, so the approval isn't racing the clock. */
export const MIN_LEAD_MS = 10 * 60_000;
const PUBLISH = "publish";
const keyFor = (postId: string) => `${PUBLISH}:${postId}`;

export type ScheduleInput = {
  projectId: string;
  threadId?: string | null;
  platform: Platform;
  caption: string;
  mediaId?: string | null;
  visibility?: "private" | "public" | null;
  planItemId?: string | null;
  at: Date;
  timezone: string;
  /** For the calendar entry made when none was named. */
  title?: string;
  format?: string;
};

/**
 * Posts at an approved time. Approving makes a `post` row and a Publish job; at the time, the job
 * posts exactly what was approved through the same code as posting now, and never posts twice.
 */
export class PostService {
  constructor(
    private posts = new PostRepository(),
    private projects = new ProjectRepository(),
    private social = new SocialRepository(),
    private runner: JobRunner = jobRunner,
    private now = () => new Date(),
    private allowed: () => ReadonlySet<string> = () => env.publishAllow,
    /** Queues the measurements of a post that went out (set by the wake module, which depends on this one). */
    public afterPosting: (postId: string, projectId: string, postedAt: Date) => Promise<void> = async () => {},
  ) {}

  schedule = async (o: ScheduleInput) => {
    if (o.at.getTime() < this.now().getTime() + 60_000) throw new AppError("bad_request", "That time has already passed. Pick a new time and approve it again.", { retryable: false });
    const owner = await this.projects.byId(o.projectId);
    if (!owner) throw new AppError("not_found", "That project doesn't exist.");
    const p = await this.posts.create({
      projectId: o.projectId,
      threadId: o.threadId ?? null,
      platform: o.platform,
      caption: o.caption,
      mediaId: o.mediaId ?? null,
      visibility: o.visibility ?? null,
      planItemId: o.planItemId ?? null,
      scheduledFor: o.at,
      meta: { timezone: o.timezone },
    });
    const planItemId = await this.placeOnCalendar(p, o);
    if (planItemId !== p.planItemId) await this.posts.update(p.id, { planItemId });
    await this.runner.enqueue({ kind: PUBLISH, runAt: o.at, projectId: o.projectId, workspaceId: owner.workspaceId, uniqueKey: keyFor(p.id), payload: { postId: p.id }, maxAttempts: 3 });
    return { ...p, planItemId };
  };

  cancel = async (me: Me, id: string) => {
    const p = await this.posts.inWorkspace(me.workspace.id, id);
    if (!p) throw new AppError("not_found", "That post doesn't exist.");
    const moved = await this.posts.move(id, "scheduled", { status: "cancelled" });
    if (!moved) throw new AppError("bad_request", p.status === "posting" ? "It's being posted right now, so it can't be cancelled." : "That post isn't waiting to go out.", { retryable: false });
    await this.runner.cancel(keyFor(id));
    await this.syncCalendar(moved, { status: "ready", post: undefined });
    return { id, status: "cancelled" as const };
  };

  /** Moves a scheduled post's time to now. It still posts exactly what was approved. */
  sendNow = async (me: Me, id: string) => {
    const p = await this.posts.inWorkspace(me.workspace.id, id);
    if (!p || p.status !== "scheduled") throw new AppError("bad_request", "That post isn't waiting to go out.", { retryable: false });
    if (!(await this.runner.runNow(keyFor(id)))) throw new AppError("bad_request", "It's already on its way.", { retryable: false });
    return { id, status: "scheduled" as const };
  };

  /** The Publish job. */
  run = async (job: JobRow, signal: AbortSignal): Promise<void> => {
    const id = String(job.payload.postId ?? "");
    const p = await this.posts.get(id);
    if (!p || p.status === "cancelled" || p.status === "published" || p.status === "draft" || p.status === "processing") return;
    if (p.status === "unsure" || p.status === "failed") return;
    // Checked again at posting time: the server may have switched the platform off since it was approved.
    if (!this.allowed().has(p.platform) && p.status === "scheduled") return this.fail(p, `Posting to ${PLATFORM_NAME[p.platform]} is turned off on this server.`);
    const accounts = await this.social.forProject(p.projectId);
    const input = { platform: p.platform, mediaId: p.mediaId, caption: p.caption, visibility: p.visibility };

    // Cut off mid-post by a restart: look before trying again.
    if (p.status === "posting") {
      const since = new Date((p.meta.startedAt as string | undefined) ?? p.scheduledFor);
      const found = await whetherPosted(input, accounts, since, signal).catch(() => undefined);
      if (found) return void (await this.finish(p, { status: "published", externalId: found.id, url: found.url }));
      if (found === undefined) return this.unsure(p, "The server restarted while it was posting");
    }
    const startedAt = this.now();
    const claimed = await this.posts.move(p.id, p.status, { status: "posting", meta: { ...p.meta, startedAt: startedAt.toISOString() } });
    if (!claimed) return;
    await this.syncCalendar(claimed, {});

    try {
      const tiktok = accounts.tiktok;
      const result = await sendPost(input, {
        accounts,
        origin: env.appUrl,
        freshTikTok: (s) => {
          if (!tiktok) throw new AppError("not_configured", "No TikTok account is linked.");
          return this.social.freshTikTok(tiktok.accountId, s);
        },
        onStep: () => {},
        signal,
      });
      await this.finish(claimed, { status: result.status, externalId: result.id, url: result.url });
    } catch (error) {
      if (error instanceof MaybePosted) {
        const found = await whetherPosted(input, accounts, startedAt, signal).catch(() => undefined);
        if (found) return void (await this.finish(claimed, { status: "published", externalId: found.id, url: found.url }));
        return this.unsure(claimed, error.message);
      }
      // Nothing reached the platform: try again if it may help, else tell the user.
      const retryable = error instanceof AppError ? error.retryable : true;
      if (retryable && job.attempts < job.maxAttempts && !signal.aborted) {
        await this.posts.move(claimed.id, "posting", { status: "scheduled" });
        throw error;
      }
      await this.fail(claimed, error instanceof Error ? error.message : String(error));
    }
  };

  /** Told by the runner when the Publish job gave up. */
  failed = async (job: JobRow, error: string) => {
    const p = await this.posts.get(String(job.payload.postId ?? ""));
    if (p && (p.status === "scheduled" || p.status === "posting")) await this.fail(p, error);
  };

  private async finish(p: PostRow, r: { status: "published" | "draft" | "processing"; externalId: string; url?: string }) {
    const done = await this.posts.update(p.id, { status: r.status, externalId: r.externalId, url: r.url ?? null, postedAt: this.now(), error: null });
    await this.syncCalendar(done, { status: "posted" });
    if (r.status === "published") await this.afterPosting(done.id, done.projectId, done.postedAt ?? this.now());
    logger.info("Scheduled post went out", { post: p.id, platform: p.platform, status: r.status });
    return done;
  }

  private async fail(p: PostRow, error: string) {
    const done = await this.posts.update(p.id, { status: "failed", error: error.slice(0, 500) });
    await this.syncCalendar(done, { status: "ready" });
    const tz = String(p.meta.timezone ?? "UTC");
    await tellUser({
      projectId: p.projectId,
      threadId: p.threadId,
      title: "A scheduled post didn't go out",
      text: `Your ${PLATFORM_NAME[p.platform]} post for ${formatAt(p.scheduledFor, tz)} didn't go out: ${error} Nothing was posted. Fix that, then ask me to schedule it again.`,
    }).catch((e) => logger.error("Couldn't tell the user a post failed", { error: errorDetails(e) }));
  }

  private async unsure(p: PostRow, why: string) {
    const done = await this.posts.update(p.id, { status: "unsure", error: why.slice(0, 500) });
    await this.syncCalendar(done, { status: "ready" });
    const tz = String(p.meta.timezone ?? "UTC");
    await tellUser({
      projectId: p.projectId,
      threadId: p.threadId,
      title: "Check a scheduled post",
      text: `Your ${PLATFORM_NAME[p.platform]} post for ${formatAt(p.scheduledFor, tz)} may or may not have gone out (${why}). Please check the account. I won't try again unless you ask, so it can't be posted twice.`,
    }).catch((e) => logger.error("Couldn't tell the user a post is unsure", { error: errorDetails(e) }));
  }

  /** Puts the scheduled post on its calendar entry, or makes an entry for it. Returns the entry's id. */
  private async placeOnCalendar(p: PostRow, o: ScheduleInput) {
    const slot = calendarSlot(o.at, o.timezone);
    const post = toScheduled(p);
    let id = p.planItemId ?? undefined;
    await this.projects.updateStudio(p.projectId, (s) => {
      const calendar = s.calendar ?? [];
      const at = id ? calendar.findIndex((x) => x.id === id) : -1;
      // The entry shows what will really go out: the approved caption, at the approved time.
      if (at >= 0) return { ...s, calendar: calendar.map((x, i) => (i === at ? { ...x, ...slot, caption: p.caption, ...(x.group && x.caption !== p.caption ? { ownCaption: true } : {}), status: "scheduled", post } : x)) };
      id = `post-${randomBytes(5).toString("hex")}`;
      const item: PlanItem = { id, ...slot, platform: p.platform, format: o.format ?? (p.mediaId ? "Post" : "Reel"), title: (o.title ?? firstLine(p.caption)).slice(0, 160), status: "scheduled", caption: p.caption, post };
      return { ...s, calendar: [...calendar, item] };
    });
    return id!;
  }

  private async syncCalendar(p: PostRow, change: Partial<PlanItem>) {
    if (!p.planItemId) return;
    const post = "post" in change ? change.post : toScheduled(p);
    await this.projects.updateStudio(p.projectId, (s) => ({
      ...s,
      calendar: (s.calendar ?? []).map((x) => (x.id === p.planItemId && (!x.post || x.post.id === p.id) ? { ...x, ...change, post } : x)),
    }));
  }
}

export const toScheduled = (p: PostRow): ScheduledPost => ({ id: p.id, at: p.scheduledFor.toISOString(), status: p.status, ...(p.url ? { url: p.url } : {}), ...(p.error ? { error: p.error } : {}) });

const firstLine = (s: string) => s.split(/\n|(?<=[.!?])\s/)[0]?.trim() || "Scheduled post";

export const postService = new PostService();
