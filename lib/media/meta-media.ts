import "server-only";
import { env } from "@/lib/env";
import { RelayError, isAbort } from "@/lib/errors";

/**
 * Meta Model API, the media parts the AI SDK doesn't cover:
 *   Muse Image (first frames), the Files API (uploaded videos), Muse Spark watching a video,
 *   and SAM 3.1 tracking an object through it. Docs: dev.meta.ai/docs
 */

const BASE = "https://api.meta.ai/v1";

/** A video Meta can read: a public URL (a deAPI render) or an uploaded file id. */
export type VideoSource = { url: string } | { fileId: string };
const videoPart = (v: VideoSource) => ("url" in v ? { type: "input_video", video_url: v.url } : { type: "input_video", file_id: v.fileId });

async function meta(path: string, init: RequestInit & { what: string; timeoutMs?: number }): Promise<Response> {
  if (!env.metaKey) throw new RelayError("no_model", "No AI model is configured on this server.", { retryable: false });
  const timeout = AbortSignal.timeout(init.timeoutMs ?? 60_000);
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { ...init, headers: { Authorization: `Bearer ${env.metaKey}`, ...init.headers }, signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  } catch (e) {
    if (init.signal?.aborted) throw e;
    if (timeout.aborted || isAbort(e)) throw new RelayError("timeout", `Meta didn't answer in time (${init.what}).`);
    throw new RelayError("upstream", `Couldn't reach Meta (${init.what}).`, { cause: e });
  }
  if (res.ok) return res;
  const body = await res.text().catch(() => "");
  console.error(`[relay] Meta ${init.what} ${res.status}`, body.slice(0, 400));
  if (res.status === 429) throw new RelayError("upstream", "Meta is rate-limiting us. Try again in a minute.", { retryable: true });
  if (res.status === 413) throw new RelayError("bad_request", "That video is too large to analyse.", { retryable: false });
  throw new RelayError("upstream", `Meta couldn't ${init.what} (${res.status}).`);
}

const json = (body: unknown) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/* ------------------------------------------------------------------ */
/* Muse Image                                                          */
/* ------------------------------------------------------------------ */

/** One PNG from Muse Image. `size` sets the aspect ratio ("768x1344" → 9:16). */
export async function generateImage(prompt: string, o: { size: string; signal?: AbortSignal }): Promise<Uint8Array> {
  const res = await meta("/images/generations", { ...json({ model: "muse-image-1.0", prompt, size: o.size, response_format: "b64_json", output_format: "png" }), what: "draw the first frame", timeoutMs: 90_000, signal: o.signal });
  const body = (await res.json()) as { data?: { b64_json?: string }[] };
  const b64 = body.data?.[0]?.b64_json;
  if (!b64) throw new RelayError("upstream", "Muse Image didn't return a picture.");
  return Buffer.from(b64, "base64");
}

/* ------------------------------------------------------------------ */
/* Files                                                               */
/* ------------------------------------------------------------------ */

/** Upload a video so Spark and SAM can read it by id. Files persist on Meta's side until deleted. */
export async function uploadVideo(file: Blob, name: string, signal?: AbortSignal): Promise<string> {
  const form = new FormData();
  form.set("purpose", "user_data");
  form.set("file", file, name);
  const res = await meta("/files", { method: "POST", body: form, what: "upload the video", timeoutMs: 120_000, signal });
  const body = (await res.json()) as { id?: string };
  if (!body.id) throw new RelayError("upstream", "Meta didn't return an id for the upload.");
  return body.id;
}

/* ------------------------------------------------------------------ */
/* Muse Spark watches a video                                          */
/* ------------------------------------------------------------------ */

/** Ask Spark about a video and get JSON back that matches `schema` (a JSON Schema). */
export async function watchVideo<T>(o: { video: VideoSource; prompt: string; schema: Record<string, unknown>; model: string; signal?: AbortSignal }): Promise<T> {
  const res = await meta("/responses", {
    ...json({
      model: o.model,
      reasoning: { effort: "low" },
      input: [{ role: "user", content: [videoPart(o.video), { type: "input_text", text: o.prompt }] }],
      text: { format: { type: "json_schema", name: "result", schema: o.schema, strict: true } },
    }),
    what: "watch the video",
    timeoutMs: 120_000,
    signal: o.signal,
  });
  const body = (await res.json()) as { output_text?: string; output?: { type: string; content?: { type: string; text?: string }[] }[] };
  const text = body.output_text ?? body.output?.find((x) => x.type === "message")?.content?.find((c) => c.type === "output_text")?.text;
  try {
    return JSON.parse(text ?? "") as T;
  } catch {
    throw new RelayError("upstream", "Muse Spark's review came back unreadable. Try again.");
  }
}

/* ------------------------------------------------------------------ */
/* SAM 3.1 tracks an object                                            */
/* ------------------------------------------------------------------ */

export type Tracking = {
  concept: string;
  frames: number;
  /** Frames where the object is visible. */
  seenFrames: number;
  /** First frame it appears in, or null if never. */
  firstFrame: number | null;
  /** Average share of the frame its box covers, when visible (0-1). */
  avgArea: number;
};

/**
 * Parse SAM 3.1's streamed text: one line per frame, `<Nf>` then objects as
 * `ord<|box;x1=..;y1=..;x2=..;y2=..;w=..;h=..|><|mask;...|>`. Only boxes are kept.
 */
export function parseTracking(text: string, concept: string): Tracking {
  const lines = text.split("\n").filter((l) => /^<\d+f>/.test(l));
  let seen = 0;
  let first: number | null = null;
  let area = 0;
  for (const line of lines) {
    const frame = Number(line.match(/^<(\d+)f>/)![1]);
    const boxes = [...line.matchAll(/<\|box;x1=(\d+);y1=(\d+);x2=(\d+);y2=(\d+);w=(\d+);h=(\d+)\|>/g)];
    if (!boxes.length) continue;
    seen++;
    if (first === null || frame < first) first = frame;
    // The largest instance is the one a viewer notices.
    area += Math.max(...boxes.map(([, x1, y1, x2, y2, w, h]) => ((+x2 - +x1 + 1) * (+y2 - +y1 + 1)) / (+w * +h)));
  }
  return { concept, frames: lines.length, seenFrames: seen, firstFrame: first, avgArea: seen ? area / seen : 0 };
}

export async function trackObject(o: { video: VideoSource; concept: string; signal?: AbortSignal }): Promise<Tracking> {
  const res = await meta("/responses", {
    ...json({
      model: "sam-3.1",
      stream: true,
      // Boxes are all we use: one-bit masks keep the stream small; don't store long clips server-side.
      metadata: { mask_encoding: "one_bit", store: "false" },
      input: [{ role: "user", content: [{ type: "input_text", text: o.concept }, videoPart(o.video)] }],
    }),
    what: "track the product in the video",
    timeoutMs: 120_000,
    signal: o.signal,
  });
  // The stream is SSE; the frames arrive as output_text deltas.
  const raw = await res.text();
  let text = "";
  for (const line of raw.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    try {
      const ev = JSON.parse(line.slice(6)) as { type?: string; delta?: string };
      if (ev.type === "response.output_text.delta" && ev.delta) text += ev.delta;
    } catch {
      /* keep-alives and [DONE] */
    }
  }
  return parseTracking(text, o.concept);
}
