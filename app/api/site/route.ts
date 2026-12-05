import { z } from "zod";
import { brandFromSite } from "@/lib/agent/brand";
import { errorResponse } from "@/lib/errors";
import { readJson } from "@/lib/http";
import { takeRun } from "@/lib/security/usage";

export const maxDuration = 60;

/**
 * POST /api/site { url } → { profile, url, title }
 * Reads a product site into a brand profile, for onboarding and the New project form.
 */
export async function POST(req: Request) {
  try {
    const { url } = await readJson(req, z.object({ url: z.string().min(1).max(300) }), { maxBytes: 2_000, invalid: "Enter a website address, like tempo.so." });
    const cookie = takeRun(req);
    const result = await brandFromSite(url, req.signal);
    return Response.json(result, { headers: { "Set-Cookie": cookie } });
  } catch (e) {
    return errorResponse(e);
  }
}
