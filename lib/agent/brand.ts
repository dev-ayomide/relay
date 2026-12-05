import "server-only";
import { generateText, Output } from "ai";
import { brandProfileSchema, type BrandProfile } from "./schemas";
import { CALL, modelFor } from "./models";
import { readPage } from "@/lib/research/jina";
import { publicSiteUrl } from "@/lib/research/url";
import { RelayError } from "@/lib/errors";

/** Read a product's site and turn it into the brand profile every later request is grounded in. */
export async function brandFromSite(rawUrl: string, signal?: AbortSignal): Promise<{ profile: BrandProfile; url: string; title: string }> {
  const url = publicSiteUrl(rawUrl);
  const page = await readPage(url, signal);

  const { output } = await generateText({
    ...CALL,
    model: modelFor("subtask"),
    abortSignal: signal,
    output: Output.object({ schema: brandProfileSchema }),
    system:
      "You read a product's website and write a brand profile for a social media manager. Be specific to this product; never generic. " +
      "Hashtags must be ones real people in this niche use on TikTok and Instagram (no '#', no spaces, no brand-name tags).",
    prompt: `Website: ${page.url}\nTitle: ${page.title}\nDescription: ${page.description}\n\n---\n${page.markdown}`,
  }).catch((e) => {
    if (e instanceof RelayError || signal?.aborted) throw e;
    throw new RelayError("upstream", "I read the site but couldn't turn it into a profile. Try again.", { cause: e });
  });

  return { profile: output, url: page.url, title: page.title };
}
