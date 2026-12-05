import "server-only";
import { env } from "@/lib/env";
import { RelayError, isAbort } from "@/lib/errors";
import { pause } from "@/lib/async";

/**
 * deAPI image-to-video (LTX-2.5). Renders a 9:16 clip from a first frame.
 * Docs: docs.deapi.ai/api/v2/videos/animations, docs.deapi.ai/api/v2/utilities/jobs
 *
 * Nothing is stored here: a render is identified by deAPI's request id, and its (expiring) result
 * URL is fetched fresh from the job whenever it's needed.
 */

const BASE = "https://api.deapi.ai/api/v2";
export const VIDEO_MODEL = "Ltx2_5_22B_Dist_INT8";
/** 9:16 at LTX-2.5's pixel budget (1,032,192 px, sides in multiples of 64). */
export const VIDEO_SIZE = { width: 768, height: 1344 } as const;
const FPS = 24;

const headers = () => {
  if (!env.deapiKey) throw new RelayError("not_configured", "Video rendering isn't set up on this server (no deAPI key).", { retryable: false });
  return { Authorization: `Bearer ${env.deapiKey}`, Accept: "application/json" };
};

async function call<T>(path: string, init: RequestInit & { what: string; timeoutMs?: number }): Promise<T> {
  const timeout = AbortSignal.timeout(init.timeoutMs ?? 30_000);
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { ...init, headers: { ...headers(), ...init.headers }, signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  } catch (e) {
    if (init.signal?.aborted) throw e;
    if (timeout.aborted || isAbort(e)) throw new RelayError("timeout", `deAPI didn't answer in time (${init.what}).`);
    throw new RelayError("upstream", `Couldn't reach deAPI (${init.what}).`, { cause: e });
  }
  const body = (await res.json().catch(() => null)) as ({ data?: T; message?: string } & Record<string, unknown>) | null;
  if (res.status === 429) {
    const kind = res.headers.get("x-ratelimit-type");
    const wait = Number(res.headers.get("retry-after") ?? 0);
    throw new RelayError(
      "upstream",
      kind === "daily" ? "The video renderer's daily limit is used up for this account. Try again tomorrow." : `The video renderer allows one render at a time on this plan. Try again in ${wait > 0 ? `${wait} seconds` : "a minute"}.`,
      { retryable: kind !== "daily" },
    );
  }
  if (res.status === 401 || res.status === 403) throw new RelayError("not_configured", "deAPI rejected our key.", { retryable: false });
  if (res.status === 402) throw new RelayError("not_configured", "The video renderer's account is out of credit.", { retryable: false });
  if (!res.ok || !body?.data) {
    console.error(`[relay] deAPI ${init.what} ${res.status}`, JSON.stringify(body).slice(0, 400));
    throw new RelayError("upstream", `deAPI couldn't ${init.what} (${res.status}).`);
  }
  return body.data;
}

/** Start rendering: the image becomes the first frame, the prompt describes the motion. */
export async function startAnimation(o: { image: Uint8Array; prompt: string; seconds: number; seed?: number; signal?: AbortSignal }): Promise<string> {
  const frames = Math.max(49, Math.min(241, Math.round(o.seconds * FPS) + 1));
  const form = new FormData();
  form.set("prompt", o.prompt.slice(0, 1500));
  form.set("model", VIDEO_MODEL);
  form.set("width", String(VIDEO_SIZE.width));
  form.set("height", String(VIDEO_SIZE.height));
  form.set("frames", String(frames));
  form.set("fps", String(FPS));
  form.set("seed", String(o.seed ?? Math.floor(Math.random() * 1e9)));
  form.set("first_frame_image", new Blob([o.image as BlobPart], { type: "image/png" }), "frame.png");
  const data = await call<{ request_id: string }>("/videos/animations", { method: "POST", body: form, what: "start the render", timeoutMs: 60_000, signal: o.signal });
  return data.request_id;
}

export type RenderJob = { status: "pending" | "processing" | "done" | "error"; progress: number; url?: string; error?: string; retryable?: boolean };

/** A render's state. `url` is pre-signed and expires: download or use it promptly. */
export async function getRender(id: string, signal?: AbortSignal): Promise<RenderJob> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new RelayError("bad_request", "That isn't a video id.", { retryable: false });
  const j = await call<{ status: RenderJob["status"]; progress?: number; result_url?: string | null; error_reason?: string | null; retryable?: boolean }>(`/jobs/${id}`, { what: "check the render", signal });
  return {
    status: j.status,
    progress: Math.max(0, Math.min(100, j.progress ?? 0)),
    url: j.status === "done" ? (j.result_url ?? undefined) : undefined,
    error: j.status === "error" ? (j.error_reason ?? "The render failed.") : undefined,
    retryable: j.retryable,
  };
}


/** Wait for a render, reporting progress. Stops waiting (not rendering) after `maxMs`. */
export async function waitForRender(id: string, o: { onProgress: (pct: number) => void; maxMs: number; signal?: AbortSignal }): Promise<RenderJob> {
  const until = Date.now() + o.maxMs;
  for (;;) {
    const job = await getRender(id, o.signal);
    if (job.status === "done" || job.status === "error") return job;
    o.onProgress(job.progress);
    if (Date.now() > until) return job;
    await pause(4000, o.signal);
  }
}
