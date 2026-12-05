import { errorResponse, RelayError } from "@/lib/errors";
import { env } from "@/lib/env";
import { uploadVideo } from "@/lib/media/meta-media";
import { DIRECT_MAX_BYTES, PROXY_MAX_BYTES, VIDEO_TYPES } from "@/lib/media/uploads";
import { takeRun } from "@/lib/security/usage";

export const maxDuration = 120;

/** GET /api/media: how the browser should upload ("direct" to Vercel Blob, or through POST below). */
export function GET() {
  const direct = !!env.blobToken;
  return Response.json({ direct, maxBytes: direct ? DIRECT_MAX_BYTES : PROXY_MAX_BYTES }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/media (multipart, field "file"): the fallback upload when Blob isn't set up. It goes
 * straight to Meta's Files API so Muse Spark and SAM can read it by id; nothing is kept here.
 * Hosting limits apply before this runs (Vercel: ~4.5 MB request bodies), so the browser checks too.
 */
const MAX_BYTES = 50 * 1024 * 1024;
const TYPES = new Set(VIDEO_TYPES);

export async function POST(req: Request) {
  try {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES + 64 * 1024) throw new RelayError("bad_request", "That video is too large (50 MB max).", { retryable: false });
    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File)) throw new RelayError("bad_request", "Attach a video file.", { retryable: false });
    if (!TYPES.has(file.type)) throw new RelayError("bad_request", "Only MP4 and MOV videos can be reviewed.", { retryable: false });
    if (file.size > MAX_BYTES) throw new RelayError("bad_request", "That video is too large (50 MB max).", { retryable: false });

    const cookie = takeRun(req);
    const name = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 80) || "video.mp4";
    const fileId = await uploadVideo(file, name, req.signal);
    return Response.json({ fileId, name, size: file.size }, { headers: { "Set-Cookie": cookie } });
  } catch (e) {
    return errorResponse(e);
  }
}
