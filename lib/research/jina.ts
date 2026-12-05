import "server-only";
import { env } from "@/lib/env";
import { fetchOrThrow, RelayError } from "@/lib/errors";

export type SitePage = { url: string; title: string; description: string; markdown: string };

/** Longest page text we pass to a model. Enough for a homepage; keeps the call fast and cheap. */
const MAX_CHARS = 12_000;

/** Read a public page as markdown with Jina Reader. Works keyless at a low rate; the key raises it. */
export async function readPage(url: URL, signal?: AbortSignal): Promise<SitePage> {
  const res = await fetchOrThrow("Jina Reader", `https://r.jina.ai/${url.href}`, {
    headers: {
      Accept: "application/json",
      "X-Return-Format": "markdown",
      "X-Retain-Images": "none",
      ...(env.jinaKey ? { Authorization: `Bearer ${env.jinaKey}` } : {}),
    },
    timeoutMs: 25_000,
    signal,
  });

  const body = (await res.json().catch(() => null)) as { data?: { title?: string; description?: string; url?: string; content?: string } } | null;
  const content = body?.data?.content?.trim();
  if (!content) throw new RelayError("upstream", `Couldn't read any text on ${url.hostname}. Is the site public?`, { retryable: false });

  return {
    url: body?.data?.url ?? url.href,
    title: body?.data?.title ?? url.hostname,
    description: body?.data?.description ?? "",
    markdown: content.slice(0, MAX_CHARS),
  };
}

/**
 * A screenshot of the page's first screen (Jina renders it in a desktop browser), or null if the
 * site can't be shot. Used to put the real product on screen at the end of a video.
 */
export async function screenshotPage(url: URL, signal?: AbortSignal): Promise<Buffer | null> {
  try {
    const res = await fetchOrThrow("Jina Reader", `https://r.jina.ai/${url.href}`, {
      headers: { Accept: "application/json", "X-Return-Format": "screenshot", ...(env.jinaKey ? { Authorization: `Bearer ${env.jinaKey}` } : {}) },
      timeoutMs: 30_000,
      signal,
    });
    const shot = ((await res.json().catch(() => null)) as { data?: { screenshotUrl?: string } } | null)?.data?.screenshotUrl;
    if (!shot?.startsWith("https://")) return null;
    const img = await fetchOrThrow("Jina Reader", shot, { timeoutMs: 20_000, signal });
    return Buffer.from(await img.arrayBuffer());
  } catch (e) {
    if (signal?.aborted) throw e;
    console.warn(`[relay] couldn't screenshot ${url.hostname}`, e);
    return null;
  }
}
