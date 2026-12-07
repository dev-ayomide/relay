import { generateText, Output } from "ai";
import { brandProfileSchema, type BrandProfile } from "@relay/shared/schemas";
import { CALL, modelFor } from "@/ai/models";
import { readPage } from "@/integrations/research/jina";
import { publicSiteUrl } from "@/integrations/research/url";
import { explain } from "@/utils/attempt";

/** Read a product's site and turn it into the brand profile every later request is grounded in. */
export async function brandFromSite(rawUrl: string, signal?: AbortSignal): Promise<{ profile: BrandProfile; url: string; title: string }> {
  const url = publicSiteUrl(rawUrl);
  const page = await readPage(url, signal);

  return explain(
    "I read the site but couldn't turn it into a profile. Try again.",
    async () => {
      const { output } = await generateText({
        ...CALL,
        model: modelFor("subtask"),
        abortSignal: signal,
        output: Output.object({ schema: brandProfileSchema }),
        system:
          "You read a product's website and write a brand profile for a social media manager. Be specific to this product; never generic. " +
          "Hashtags must be ones real people in this niche use on TikTok and Instagram (no '#', no spaces, no brand-name tags).",
        prompt: `Website: ${page.url}\nTitle: ${page.title}\nDescription: ${page.description}\n\n---\n${page.markdown}`,
      });
      return { profile: output, url: page.url, title: page.title };
    },
    signal,
  );
}
