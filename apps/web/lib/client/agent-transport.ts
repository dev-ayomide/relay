import { DefaultChatTransport, readUIMessageStream } from "ai";
import type { ProjectContext } from "@relay/shared/schemas";
import type { RelayUIMessage } from "@relay/shared/ui";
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

const transport = new DefaultChatTransport<RelayUIMessage>({ api: "/api/agent", fetch: checkedFetch });

/**
 * One agent run. Yields the assistant message as it grows (text, tool parts, canvas parts), so the
 * caller can redraw after every chunk. Throws AgentError for request failures and for errors the
 * server reports mid-stream.
 */
export async function* streamAgent(opts: {
  chatId: string;
  messages: RelayUIMessage[];
  project: ProjectContext;
  signal: AbortSignal;
  /** When the history ends in an assistant message, the run continues it: pass it here. */
  resume?: RelayUIMessage;
}): AsyncGenerator<RelayUIMessage> {
  const stream = await transport.sendMessages({
    trigger: "submit-message",
    chatId: opts.chatId,
    messageId: undefined,
    messages: opts.messages,
    abortSignal: opts.signal,
    body: { project: opts.project },
  });

  let streamError: string | null = null;
  for await (const message of readUIMessageStream<RelayUIMessage>({ stream, message: opts.resume, onError: (e) => (streamError = e instanceof Error ? e.message : String(e)) })) {
    yield message;
  }
  if (streamError) throw new AgentError("upstream", streamError, true);
}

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

export async function socialStatus(): Promise<SocialStatus> {
  const res = await checkedFetch("/api/connect", { cache: "no-store" });
  return (await res.json()) as SocialStatus;
}

export async function disconnectSocial(platform: string): Promise<SocialStatus["accounts"]> {
  const res = await checkedFetch(`/api/connect/${platform}`, { method: "DELETE" });
  return ((await res.json()) as { accounts: SocialStatus["accounts"] }).accounts;
}

type ConnectResult = { ok: true; accounts: SocialStatus["accounts"] } | { ok: false; error?: string; cancelled?: boolean };

/**
 * Run the connect flow in a popup (Facebook Login, or the dev test account). Resolves when the
 * popup reports back or is closed. Must be called straight from a click, or browsers block it.
 */
export function connectInPopup(platform: string): Promise<ConnectResult> {
  const popup = window.open(`/api/connect/${platform}`, "relay-connect", "popup,width=560,height=720");
  if (!popup) {
    // Popup blocked: do it in this tab; the result page links back to the workspace.
    // An API route, not a page: a full navigation is the point (the router can't follow a 302 to Facebook).
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = `/api/connect/${platform}`;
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
