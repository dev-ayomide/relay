import { env } from "@/config/env";
import { fetchOrThrow } from "@/integrations/request";

export const EMBED_MODEL = "voyage-4-lite";

/** True when embeddings can be made. Without a key, memory search is keyword-only. */
export const canEmbed = () => !!env.voyageKey;

/**
 * Embeds texts with Voyage. "query" for what we search with, "document" for what we store: Voyage
 * tunes each side differently. Returns one 1024-number vector per text.
 */
export async function embed(texts: string[], inputType: "query" | "document", signal?: AbortSignal): Promise<number[][]> {
  const res = await fetchOrThrow("Voyage", "https://api.voyageai.com/v1/embeddings", {
    what: "embedding",
    method: "POST",
    timeoutMs: 8_000,
    signal,
    headers: { authorization: `Bearer ${env.voyageKey}`, "content-type": "application/json" },
    body: JSON.stringify({ model: EMBED_MODEL, input: texts, input_type: inputType, output_dimension: 1024 }),
  });
  const body = (await res.json()) as { data: { embedding: number[]; index: number }[] };
  return body.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}
