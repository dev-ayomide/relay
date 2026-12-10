import { tool } from "ai";
import { z } from "zod";
import { AssetService } from "@/modules/assets/service";
import { canvasNode, runOnNode } from "../canvas";
import type { ToolContext } from "./context";

const SOURCE = { upload: "yours", site: "from your site", made: "made before" } as const;

export const findAssets = ({ writer, project }: ToolContext) =>
  tool({
    description:
      "Find real pictures to use before making anything with AI: images the user uploaded, screenshots of the product's site (taken now if there are none from this week), and slides Relay made before. " +
      "Best matches for `query` first. Pass an asset's id to make_media as `asset` to use it.",
    inputSchema: z.object({
      query: z.string().max(200).optional().describe("What the picture should show, e.g. 'pricing page' or 'the timer on a phone'"),
      site: z.boolean().optional().describe("Take fresh screenshots of the site even if there are recent ones"),
      limit: z.number().int().min(1).max(12).default(6),
    }),
    execute: async ({ query, site, limit }, { toolCallId, abortSignal }) => {
      const node = canvasNode(writer, { action: "read", title: query ? `Find pictures: ${query.slice(0, 40)}` : "Find your pictures", call: toolCallId });
      node.start("Looking through your assets");
      return runOnNode(node, async () => {
        const { assets, note } = await new AssetService().find(project, { query, site, limit, signal: abortSignal, onStep: (line) => node.step(line) });
        const counts = (["upload", "site", "made"] as const).map((s) => [s, assets.filter((a) => a.source === s).length] as const).filter(([, n]) => n);
        node.done(assets.length ? counts.map(([s, n]) => `${n} ${SOURCE[s]}`).join(" · ") : "Nothing yet", { slides: assets.slice(0, 4).map((a) => a.url) });
        return {
          summary: assets.length ? `Found ${assets.length} picture${assets.length > 1 ? "s" : ""}: ${assets.map((a) => `${a.title} (${a.kind}, id ${a.id})`).join("; ")}.` : "No pictures found.",
          assets,
          ...(note ? { note } : {}),
        };
      });
    },
  });
