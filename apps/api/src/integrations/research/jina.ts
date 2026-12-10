import sharp from "sharp";
import { env } from "@/config/env";
import { AppError } from "@/http/errors";
import { fetchOrThrow } from "@/integrations/request";

export type SitePage = { url: string; title: string; description: string; markdown: string };

/** Longest page text kept by default. Enough for a homepage; keeps the call fast and cheap. */
const MAX_CHARS = 12_000;

/** Read a public page as markdown with Jina Reader. Works keyless at a low rate; the key raises it. */
export async function readPage(url: URL, signal?: AbortSignal, maxChars = MAX_CHARS): Promise<SitePage> {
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
  if (!content) throw new AppError("upstream", `Couldn't read any text on ${url.hostname}. Is the site public?`, { retryable: false });

  return {
    url: body?.data?.url ?? url.href,
    title: body?.data?.title ?? url.hostname,
    description: body?.data?.description ?? "",
    markdown: content.slice(0, maxChars),
  };
}

/** A picture with almost no variation: a page caught before it drew anything. */
export async function isBlank(img: Uint8Array) {
  const { channels } = await sharp(img).stats();
  return channels.slice(0, 3).every((c) => c.stdev < 3);
}

/**
 * The page's first screen, as a desktop browser shows it; null when Jina has no picture of it. A
 * blank capture (the page hadn't drawn yet) is retried once, waiting for a headline and skipping
 * Jina's cache, which may hold the blank one.
 */
export async function screenshotPage(url: URL, signal?: AbortSignal): Promise<Buffer | null> {
  for (const retry of [false, true]) {
    const res = await fetchOrThrow("Jina Reader", `https://r.jina.ai/${url.href}`, {
      headers: {
        Accept: "application/json",
        "X-Return-Format": "screenshot",
        ...(retry ? { "X-No-Cache": "true", "X-Wait-For-Selector": "h1" } : {}),
        ...(env.jinaKey ? { Authorization: `Bearer ${env.jinaKey}` } : {}),
      },
      timeoutMs: 30_000,
      signal,
    });
    const shot = ((await res.json().catch(() => null)) as { data?: { screenshotUrl?: string } } | null)?.data?.screenshotUrl;
    if (!shot?.startsWith("https://")) return null;
    const img = Buffer.from(await (await fetchOrThrow("Jina Reader", shot, { timeoutMs: 20_000, signal })).arrayBuffer());
    if (!(await isBlank(img))) return img;
  }
  return null;
}
