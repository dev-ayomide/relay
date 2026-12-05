import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { env } from "@/lib/env";
import { errorResponse, RelayError } from "@/lib/errors";
import { DIRECT_MAX_BYTES, VIDEO_TYPES } from "@/lib/media/uploads";
import { getStory } from "@/lib/video/make-story";
import { isReelPath } from "@/lib/video/story";
import { takeRun } from "@/lib/security/usage";

/**
 * POST /api/media/upload: Vercel Blob's client-upload handshake. The browser asks for a short-lived
 * token scoped to one MP4/MOV path (≤100 MB), then sends the bytes to Blob itself, so they never
 * pass through a function. Review uploads delete themselves after a day; a story's MP4 (rendered
 * in the browser) is kept with the story.
 */
export async function POST(req: Request) {
  try {
    if (!env.blobToken) throw new RelayError("not_configured", "Direct uploads aren't set up on this server.", { retryable: false });
    const body = (await req.json().catch(() => null)) as HandleUploadBody | null;
    if (!body?.type) throw new RelayError("bad_request", "Bad upload request.", { retryable: false });
    // A story's MP4, rendered in the browser, goes to a fixed path (stories/<id>/reel.mp4) and doesn't
    // count as a run (making the story did). Any other upload is a video for review, and counts.
    const reel = body.type === "blob.generate-client-token" && isReelPath(body.payload.pathname);
    const cookie = body.type === "blob.generate-client-token" && !reel ? takeRun(req) : undefined;
    const json = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (reel) {
          const id = pathname.split("/")[1];
          if (!(await getStory(id))) throw new RelayError("not_found", "That video doesn't exist.", { retryable: false });
          return { allowedContentTypes: ["video/mp4"], maximumSizeInBytes: DIRECT_MAX_BYTES, addRandomSuffix: false, allowOverwrite: true, validUntil: Date.now() + 10 * 60_000 };
        }
        if (!/^uploads\/[\w.\- ]+\.(mp4|mov)$/i.test(pathname)) throw new RelayError("bad_request", "Only MP4 and MOV videos can be reviewed.", { retryable: false });
        return { allowedContentTypes: VIDEO_TYPES, maximumSizeInBytes: DIRECT_MAX_BYTES, addRandomSuffix: true, ttlDays: 1, validUntil: Date.now() + 10 * 60_000 };
      },
    });
    return Response.json(json, cookie ? { headers: { "Set-Cookie": cookie } } : undefined);
  } catch (e) {
    return errorResponse(e);
  }
}
