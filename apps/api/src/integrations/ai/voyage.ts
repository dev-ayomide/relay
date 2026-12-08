import { env } from "@/config/env";
import { failed, request } from "@/integrations/request";

export const EMBED_MODEL = "voyage-4-lite";

// Free Voyage accounts allow 3 requests a minute. After a 429, stop asking for a minute instead
// of spending every request on another refusal; what's saved meanwhile is embedded later in a batch.
const PAUSE_MS = 60_000;
let pausedUntil = 0;

/** True when embeddings can be made now. Without a key, or while paused, memory search is keyword-only. */
export const canEmbed = () => !!env.voyageKey && Date.now() >= pausedUntil;

/** For tests. */
export const resumeEmbedding = () => (pausedUntil = 0);

/**
 * Embeds texts with Voyage. "query" for what we search with, "document" for what we store: Voyage
 * tunes each side differently. Returns one 1024-number vector per text.
 */
export async function embed(texts: string[], inputType: "query" | "document", signal?: AbortSignal): Promise<number[][]> {
  const res = await request("Voyage", "https://api.voyageai.com/v1/embeddings", {
    what: "embedding",
    method: "POST",
    timeoutMs: 8_000,
    signal,
    headers: { authorization: `Bearer ${env.voyageKey}`, "content-type": "application/json" },
    body: JSON.stringify({ model: EMBED_MODEL, input: texts, input_type: inputType, output_dimension: 1024 }),
  });
  if (res.status === 429) pausedUntil = Date.now() + PAUSE_MS;
  if (!res.ok) return failed("Voyage", res);
  const body = (await res.json()) as { data: { embedding: number[]; index: number }[] };
  return body.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}
