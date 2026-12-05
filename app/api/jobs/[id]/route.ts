import { errorResponse, RelayError } from "@/lib/errors";
import { getRender } from "@/lib/media/deapi";
import { getStory, reelUrl } from "@/lib/video/make-story";
import { isStoryId } from "@/lib/video/story";

/**
 * GET /api/jobs/:id: a video by id.
 * - A story (st_…): its storyboard, plus the MP4's URL once the browser has rendered and uploaded it.
 * - A deAPI render (uuid): its status and, when done, a fresh pre-signed (expiring) URL.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = (await params).id;
    if (isStoryId(id)) {
      const [story, url] = await Promise.all([getStory(id), reelUrl(id)]);
      if (!story) throw new RelayError("not_found", "That video doesn't exist (or has expired).", { retryable: false });
      return Response.json({ status: url ? "done" : "rendering", progress: 0, url: url ?? undefined, story }, { headers: { "Cache-Control": "no-store" } });
    }
    const job = await getRender(id, req.signal);
    return Response.json(job, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
