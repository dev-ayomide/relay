import type { IncomingMessage } from "node:http";
import { handleUpload } from "@vercel/blob/client";
import { isReelPath } from "@relay/shared/story";
import { DIRECT_MAX_BYTES, IMAGE_MAX_BYTES, IMAGE_TYPES, PROXY_MAX_BYTES, SOURCE_MAX_BYTES, SOURCE_TYPES, VIDEO_TYPES } from "@relay/shared/uploads";
import { env } from "@/config/env";
import { AppError } from "@/http";
import { uploadVideo } from "@/integrations/media/meta-media";
import { getStory } from "@/video/make-story";
import type { UploadBody, UploadedFile, UploadLimits } from "./dto";

const TOKEN_MS = 10 * 60_000;

export class MediaService {
  limits = (): UploadLimits => {
    const direct = !!env.blobToken;
    return { direct, maxBytes: direct ? DIRECT_MAX_BYTES : PROXY_MAX_BYTES };
  };

  /** The fallback when Blob isn't set up: the video goes straight to Meta's Files API. */
  receive = async (file: File, signal: AbortSignal): Promise<UploadedFile> => {
    const name = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 80) || "video.mp4";
    return { fileId: await uploadVideo(file, name, signal), name, size: file.size };
  };

  /** A short-lived token for one MP4/MOV or picture path, so the browser can upload to Blob itself. */
  authorizeUpload = (body: UploadBody, req: IncomingMessage) =>
    handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (isReelPath(pathname)) {
          if (!(await getStory(pathname.split("/")[1]))) throw new AppError("not_found", "That video doesn't exist.");
          return { allowedContentTypes: ["video/mp4"], maximumSizeInBytes: DIRECT_MAX_BYTES, addRandomSuffix: false, allowOverwrite: true, validUntil: Date.now() + TOKEN_MS };
        }
        // Pictures for the asset library are kept; videos for review expire after a day.
        if (/^assets\/[\w.\- ]+\.(jpe?g|png|webp)$/i.test(pathname)) {
          return { allowedContentTypes: IMAGE_TYPES, maximumSizeInBytes: IMAGE_MAX_BYTES, addRandomSuffix: true, validUntil: Date.now() + TOKEN_MS };
        }
        // Files to read (PDF, Markdown, text) are kept a week: long enough to read again in the chat.
        if (/^sources\/[\w.\- ]+\.(pdf|md|txt)$/i.test(pathname)) {
          return { allowedContentTypes: SOURCE_TYPES, maximumSizeInBytes: SOURCE_MAX_BYTES, addRandomSuffix: true, ttlDays: 7, validUntil: Date.now() + TOKEN_MS };
        }
        if (!/^uploads\/[\w.\- ]+\.(mp4|mov)$/i.test(pathname)) throw new AppError("bad_request", "Only MP4 and MOV videos can be reviewed.");
        return { allowedContentTypes: VIDEO_TYPES, maximumSizeInBytes: DIRECT_MAX_BYTES, addRandomSuffix: true, ttlDays: 1, validUntil: Date.now() + TOKEN_MS };
      },
    });
}
