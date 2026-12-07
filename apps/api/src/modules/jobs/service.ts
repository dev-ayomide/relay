import { isStoryId } from "@relay/shared/story";
import { AppError } from "@/http";
import { getRender } from "@/integrations/media/deapi";
import { getStory, reelUrl } from "@/video/make-story";

export class JobsService {
  /**
   * A video by id.
   * - A story (st_…): its storyboard, plus the MP4's URL once the browser has rendered and uploaded it.
   * - A deAPI render (uuid): its status and, when done, a fresh pre-signed (expiring) URL.
   */
  get = async (id: string, signal: AbortSignal) => {
    if (!isStoryId(id)) return getRender(id, signal);
    const [story, url] = await Promise.all([getStory(id), reelUrl(id)]);
    if (!story) throw new AppError("not_found", "That video doesn't exist (or has expired).");
    return { status: url ? "done" : "rendering", progress: 0, url: url ?? undefined, story };
  };
}
