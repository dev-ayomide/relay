import type { Tool } from "ai";
import type { StudioState } from "@relay/shared/workspace";
import type { BrandProfile, PlanItem } from "@relay/shared/schemas";
import type { DraftOutput, ReadSourceOutput, ResearchOutput } from "@relay/shared/ui";
import { applyEdit, type CalendarEdit } from "@relay/shared/calendar";
import { optional } from "@/utils/attempt";
import { errorDetails } from "@/http/errors";
import type { RunRepository } from "../repository";

/** Where a finished tool's result is kept: an artifact, a run step, and the project's Studio. */
export type RunRecorder = {
  runId: string;
  projectId: string;
  runs: RunRepository;
  /** Applies a change to the project's Studio state (calendar, copy library, research). */
  updateStudio: (fn: (s: StudioState) => StudioState) => Promise<void>;
  setProfile: (p: BrandProfile) => Promise<void>;
  /** Makes a saved result findable by meaning (a no-op without an embedding key). */
  index?: (artifactId: string, text: string) => Promise<void>;
  /** Steps this run already finished before a restart, so numbering carries on. */
  stepsBefore?: number;
};

const TYPE: Record<string, string> = {
  read_site: "profile",
  read_source: "source",
  research: "research",
  plan_week: "plan",
  plan_calendar: "plan",
  write_copy: "copy",
  write_brief: "brief",
  draft_content: "draft",
  make_video: "video",
  make_media: "video",
  critique_video: "review",
  review_content: "review",
  publish: "post",
  get_insights: "insights",
  get_performance: "insights",
  reply: "replies",
  send_reply: "reply",
};

type Out = { summary?: string; title?: string; jobId?: string; id?: string; platform?: string; kind?: string; source?: { url?: string; title?: string } };
type In = { jobId?: string; brief?: string; draft?: string };

/**
 * Wraps a server tool so its work is recorded as it happens: a run step while it runs, then an
 * artifact with the full result, linked to what it was made from. No extra model call; a failure to
 * record is logged and never fails the tool.
 */
export function tracked<T extends Tool>(rec: RunRecorder, name: string, t: T, next: () => number): T {
  const execute = t.execute;
  if (!execute) return t;
  const wrapped = async (input: unknown, options: { toolCallId: string; abortSignal?: AbortSignal }) => {
    const n = next();
    const stepId = await optional("Recording a run step", () => rec.runs.startStep(rec.runId, n, name, options.toolCallId, input));
    try {
      const output = await (execute as (i: unknown, o: unknown) => Promise<unknown>)(input, options);
      const artifactId = await optional("Saving an artifact", () => save(rec, name, input as In, output as Out));
      await optional("Filing a tool result", () => file(rec, name, options.toolCallId, output));
      if (stepId) await optional("Recording a run step", () => rec.runs.finishStep(stepId, { status: "done", resultRef: artifactId }));
      return output;
    } catch (error) {
      if (stepId) await optional("Recording a run step", () => rec.runs.finishStep(stepId, { status: "failed", error: String(errorDetails(error).message).slice(0, 500) }));
      throw error;
    }
  };
  return { ...t, execute: wrapped } as T;
}

async function save(rec: RunRecorder, name: string, input: In, output: Out) {
  const type = name === "make_media" && output.kind && output.kind !== "video" ? output.kind : name === "read_source" && output.kind === "site" ? "profile" : (TYPE[name] ?? name);
  const ref = name === "make_video" || name === "make_media" ? output.jobId : name === "write_brief" || name === "draft_content" ? output.id : name === "publish" && output.id ? `${output.platform}:${output.id}` : name === "read_source" ? output.source?.url : undefined;
  const id = await rec.runs.saveArtifact({ projectId: rec.projectId, runId: rec.runId, type, title: (output.source?.title ?? output.summary ?? output.title ?? type).slice(0, 200), ref, body: output });
  if (input.jobId && (name === "publish" || name === "critique_video" || name === "review_content")) await rec.runs.linkByRef(rec.projectId, id, input.jobId, name === "publish" ? "posts" : "reviews");
  if (input.draft && name === "review_content") await rec.runs.linkByRef(rec.projectId, id, input.draft, "reviews");
  if (input.brief && name === "draft_content") await rec.runs.linkByRef(rec.projectId, id, input.brief, "drafts");
  void rec.index?.(id, [output.title, output.summary].filter(Boolean).join(". ") || type);
  return id;
}

/**
 * Files a result where the user keeps working with it, the same way whether or not a browser is
 * watching: a new plan replaces the calendar, copy joins the library, research replaces the last.
 */
export async function file(rec: Pick<RunRecorder, "updateStudio" | "setProfile">, name: string, toolCallId: string, output: unknown) {
  switch (name) {
    case "read_site":
      return rec.setProfile((output as { profile: BrandProfile }).profile);
    case "read_source": {
      const o = output as ReadSourceOutput;
      return o.kind === "site" ? rec.setProfile(o.profile) : undefined;
    }
    case "plan_week":
    case "plan_calendar": {
      const { items, edit } = output as { items: PlanItem[]; edit?: CalendarEdit };
      return rec.updateStudio((s) => ({ ...s, calendar: edit ? applyEdit(s.calendar ?? [], edit) : items }));
    }
    case "write_copy": {
      const { title, items } = output as { title: string; items: string[] };
      const now = Date.now();
      const added = items.map((text, i) => ({ id: `${toolCallId}-${i}`, text, batch: title, createdAt: now }));
      return rec.updateStudio((s) => ({ ...s, library: [...added, ...(s.library ?? []).filter((x) => !added.some((a) => a.id === x.id))].slice(0, 200) }));
    }
    case "draft_content": {
      const { angles, chosen, brief } = output as DraftOutput;
      const now = Date.now();
      const order = [chosen, ...angles.map((_, i) => i).filter((i) => i !== chosen)];
      const added = order.map((i) => ({ id: `${toolCallId}-${i}`, text: angles[i].hook, batch: `Draft: ${brief.topic}`.slice(0, 80), createdAt: now }));
      return rec.updateStudio((s) => ({ ...s, library: [...added, ...(s.library ?? []).filter((x) => !added.some((a) => a.id === x.id))].slice(0, 200) }));
    }
    case "research": {
      const { posts, patterns, hashtags, query } = output as ResearchOutput;
      return rec.updateStudio((s) => ({ ...s, research: { posts, patterns, hashtags, query, at: Date.now() } }));
    }
  }
}
