import { errorResponse } from "@/lib/errors";
import { getRender } from "@/lib/media/deapi";

/**
 * GET /api/jobs/:id: a render's status and, when done, a fresh (pre-signed, expiring) URL.
 * The browser keeps only the id; it asks here whenever it needs to play the video.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const job = await getRender((await params).id, req.signal);
    return Response.json(job, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
