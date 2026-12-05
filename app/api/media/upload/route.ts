import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { env } from "@/lib/env";
import { errorResponse, RelayError } from "@/lib/errors";
import { DIRECT_MAX_BYTES, VIDEO_TYPES } from "@/lib/media/uploads";
import { takeRun } from "@/lib/security/usage";

/**
 * POST /api/media/upload: Vercel Blob's client-upload handshake. The browser asks for a short-lived
 * token scoped to one MP4/MOV path (≤100 MB), then sends the bytes to Blob itself, so they never
 * pass through a function. Uploads delete themselves after a day.
 */
export async function POST(req: Request) {
  try {
    if (!env.blobToken) throw new RelayError("not_configured", "Direct uploads aren't set up on this server.", { retryable: false });
    const body = (await req.json().catch(() => null)) as HandleUploadBody | null;
    if (!body?.type) throw new RelayError("bad_request", "Bad upload request.", { retryable: false });
    // Issuing a token counts as a run; Blob's completion callback doesn't.
    const cookie = body.type === "blob.generate-client-token" ? takeRun(req) : undefined;
    const json = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!/^uploads\/[\w.\- ]+\.(mp4|mov)$/i.test(pathname)) throw new RelayError("bad_request", "Only MP4 and MOV videos can be reviewed.", { retryable: false });
        return { allowedContentTypes: VIDEO_TYPES, maximumSizeInBytes: DIRECT_MAX_BYTES, addRandomSuffix: true, ttlDays: 1, validUntil: Date.now() + 10 * 60_000 };
      },
    });
    return Response.json(json, cookie ? { headers: { "Set-Cookie": cookie } } : undefined);
  } catch (e) {
    return errorResponse(e);
  }
}
