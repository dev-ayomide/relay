import { readUIMessageStream, type UIMessageChunk } from "ai";
import type { AgentInput, RunHeader } from "@relay/shared/workspace";
import type { RelayUIMessage } from "@relay/shared/ui";
import type { Asset } from "@relay/shared/schemas";
import type { ErrorBody, ErrorCode } from "@relay/shared/errors";

/** A failed agent request, with a message that's safe and useful to show in the chat. */
export class AgentError extends Error {
  constructor(
    readonly code: ErrorCode | "network",
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "AgentError";
  }
}

/** Turn a non-2xx response from our routes into an AgentError carrying the server's own message. */
async function failFrom(res: Response): Promise<never> {
  const body = (await res.json().catch(() => null)) as Partial<ErrorBody> | null;
  const e = body?.error;
  throw new AgentError(e?.code ?? "upstream", e?.message ?? `The server answered ${res.status}.`, e?.retryable ?? res.status >= 500);
}

const checkedFetch: typeof fetch = async (input, init) => {
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch (e) {
    if (init?.signal?.aborted) throw e;
    throw new AgentError("network", "Couldn't reach Relay. Check your connection and try again.", true);
  }
  return res.ok ? res : failFrom(res);
};

/** Fired when any request finds the session gone, so the app can send the user to sign in. */
export const SIGNED_OUT = "relay:signed-out";

/** JSON request to our API. A 401 also tells the app the session has ended. */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  try {
    const res = await checkedFetch(`/api${path}`, {
      cache: "no-store",
      ...rest,
      ...(json === undefined ? {} : { body: JSON.stringify(json), headers: { "Content-Type": "application/json", ...rest.headers } }),
    });
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof AgentError && e.code === "unauthorized") window.dispatchEvent(new Event(SIGNED_OUT));
    throw e;
  }
}

/** Reads server-sent events: yields each `data:` payload, parsed, until [DONE]. */
export async function* readEvents(res: Response): AsyncGenerator<unknown> {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    let end: number;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const event = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const data = event
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (!data) continue;
      if (data === "[DONE]") return;
      yield JSON.parse(data);
    }
  }
}

/** Where a run's events come from: a new request to the agent, or a run already going on the server. */
export type RunSource = { input: AgentInput } | { runId: string };

export type RunEvent = { kind: "header"; header: RunHeader } | { kind: "message"; message: RelayUIMessage };

/**
 * Follows one run. The run lives on the server: leaving (the signal) only stops listening. Yields the
 * run's header first, then the assistant message as it grows, so the caller can redraw after every
 * chunk. Throws AgentError for request failures and for errors the server reports mid-stream.
 */
export async function* streamRun(source: RunSource, signal: AbortSignal): AsyncGenerator<RunEvent> {
  const res =
    "input" in source
      ? await checkedFetch("/api/agent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(source.input), signal })
      : await checkedFetch(`/api/runs/${source.runId}/stream`, { cache: "no-store", signal });
  const events = readEvents(res);
  const first = await events.next();
  const header = first.value as RunHeader | undefined;
  if (first.done || header?.type !== "relay-run") throw new AgentError("upstream", "The run couldn't be followed. Reload the chat.", true);
  yield { kind: "header", header };

  const stream = new ReadableStream<UIMessageChunk>({
    async pull(ctrl) {
      const next = await events.next();
      if (next.done) ctrl.close();
      else ctrl.enqueue(next.value as UIMessageChunk);
    },
  });
  let streamError: string | null = null;
  for await (const message of readUIMessageStream<RelayUIMessage>({ stream, message: header.base ?? undefined, onError: (e) => (streamError = e instanceof Error ? e.message : String(e)) })) {
    yield { kind: "message", message };
  }
  if (streamError) throw new AgentError("upstream", streamError, true);
}

/** Ask the server to stop a run. */
export const stopRun = (runId: string) => api<{ stopped: boolean }>(`/runs/${runId}/stop`, { method: "POST" });

/** How this server takes uploads: straight to Vercel Blob, or through /api/media (small files only). */
export async function uploadLimits(): Promise<{ direct: boolean; maxBytes: number }> {
  const res = await checkedFetch("/api/media", { cache: "no-store" });
  return (await res.json()) as { direct: boolean; maxBytes: number };
}

/**
 * Upload a video for review. Direct: the browser sends it to Vercel Blob (token from
 * /api/media/upload) and we keep its URL. Otherwise it goes through /api/media to Meta's Files API.
 */
export async function uploadMedia(file: File, direct: boolean, onProgress?: (pct: number) => void): Promise<{ name: string; videoUrl?: string; fileId?: string }> {
  const name = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 80) || "video.mp4";
  if (direct) {
    const { upload } = await import("@vercel/blob/client");
    try {
      const blob = await upload(`uploads/${name}`, file, {
        access: "public",
        handleUploadUrl: "/api/media/upload",
        contentType: file.type,
        multipart: file.size > 8 * 1024 * 1024,
        onUploadProgress: (p) => onProgress?.(p.percentage),
      });
      return { name, videoUrl: blob.url };
    } catch (e) {
      throw new AgentError("upstream", e instanceof Error && e.message ? e.message.replace(/^Vercel Blob: /, "") : "Couldn't upload the video.", true);
    }
  }
  const form = new FormData();
  form.set("file", file, name);
  const res = await checkedFetch("/api/media", { method: "POST", body: form });
  return (await res.json()) as { fileId: string; name: string };
}

/**
 * Add a picture to a project's assets: the browser sends it to Vercel Blob, then the server checks
 * it, describes it and keeps it. Needs Blob; there's no fallback for pictures.
 */
export async function uploadAsset(file: File, projectId: string): Promise<Asset> {
  const name = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 80) || "picture.jpg";
  const { upload } = await import("@vercel/blob/client");
  let url: string;
  try {
    url = (await upload(`assets/${name}`, file, { access: "public", handleUploadUrl: "/api/media/upload", contentType: file.type })).url;
  } catch (e) {
    throw new AgentError("upstream", e instanceof Error && e.message ? e.message.replace(/^Vercel Blob: /, "") : "Couldn't upload the picture.", true);
  }
  return api<Asset>(`/projects/${projectId}/assets`, { method: "POST", json: { url, name } });
}

/** Upload a PDF, Markdown or text file for read_source. Needs Blob; returns the file's URL. */
export async function uploadSource(file: File): Promise<{ name: string; sourceUrl: string }> {
  const name = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 80) || "file.txt";
  const { upload } = await import("@vercel/blob/client");
  try {
    const blob = await upload(`sources/${name}`, file, { access: "public", handleUploadUrl: "/api/media/upload", contentType: file.type || (name.endsWith(".md") ? "text/markdown" : "text/plain") });
    return { name, sourceUrl: blob.url };
  } catch (e) {
    throw new AgentError("upstream", e instanceof Error && e.message ? e.message.replace(/^Vercel Blob: /, "") : "Couldn't upload the file.", true);
  }
}

/** POST /api/site: read a site into a brand profile (onboarding, New project). */
export async function readSite(url: string, signal?: AbortSignal) {
  const res = await checkedFetch("/api/site", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url }), signal });
  return (await res.json()) as { profile: import("@relay/shared/schemas").BrandProfile; url: string; title: string };
}

/* ------------------------------------------------------------------ */
/* Linked social accounts                                              */
/* ------------------------------------------------------------------ */

export type SocialStatus = {
  available: Record<"facebook" | "instagram" | "tiktok", boolean>;
  canPublish: Record<"facebook" | "instagram" | "tiktok", boolean>;
  testMode: boolean;
  accounts: { facebook?: { name: string; id: string }; instagram?: { username: string; id: string }; tiktok?: { name: string; id: string } };
};

export const socialStatus = () => api<SocialStatus>("/connect");

export const disconnectSocial = async (platform: string) => (await api<{ accounts: SocialStatus["accounts"] }>(`/connect/${platform}`, { method: "DELETE" })).accounts;

type ConnectResult = { ok: true; accounts: SocialStatus["accounts"] } | { ok: false; error?: string; cancelled?: boolean };

/**
 * Run the connect flow in a popup (Facebook Login, or the dev test account). The account is kept
 * on the server and, with a project id, linked to that project. Resolves when the popup reports
 * back or is closed. Must be called straight from a click, or browsers block it.
 */
export function connectInPopup(platform: string, projectId?: string): Promise<ConnectResult> {
  const url = `/api/connect/${platform}${projectId ? `?project=${projectId}` : ""}`;
  const popup = window.open(url, "relay-connect", "popup,width=560,height=720");
  if (!popup) {
    // Popup blocked: do it in this tab; the result page links back to the workspace.
    // An API route, not a page: a full navigation is the point (the router can't follow a 302 to Facebook).
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = url;
    return new Promise(() => {});
  }
  return new Promise((resolve) => {
    const done = (r: ConnectResult) => {
      window.removeEventListener("message", onMessage);
      clearInterval(watch);
      resolve(r);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.source !== "relay-connect" || e.data?.platform !== platform) return;
      done(e.data.ok ? { ok: true, accounts: e.data.accounts } : { ok: false, error: e.data.error });
    };
    window.addEventListener("message", onMessage);
    const watch = setInterval(() => popup.closed && done({ ok: false, cancelled: true }), 500);
  });
}
