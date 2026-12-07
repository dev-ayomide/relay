import type { IncomingMessage } from "node:http";
import { Readable } from "node:stream";
import type { RequestHandler, Response as ExpressResponse } from "express";
import { isReelPath } from "@relay/shared/story";
import { PROXY_MAX_BYTES, VIDEO_TYPES } from "@relay/shared/uploads";
import { env } from "@/config/env";
import { AppError } from "@/http";
import { bodyOf, limitRuns } from "@/middlewares";
import type { UploadBody } from "./dto";

const FORM_OVERHEAD = 64 * 1024;

const tooLarge = () => new AppError("bad_request", "That video is too large (4.5 MB max).");

export const videoOf = (res: ExpressResponse) => res.locals.video as File;

export const videoUpload: RequestHandler = async (req, res, next) => {
  const file = (await readForm(req)).get("file");
  if (!(file instanceof File)) throw new AppError("bad_request", "Attach a video file.");
  if (!VIDEO_TYPES.includes(file.type)) throw new AppError("bad_request", "Only MP4 and MOV videos can be reviewed.");
  if (file.size > PROXY_MAX_BYTES) throw tooLarge();
  res.locals.video = file;
  next();
};

/** With Blob set up, videos go straight there and never through this server. */
export const fallbackOnly: RequestHandler = (_req, _res, next) => {
  if (env.blobToken) return next(new AppError("not_found", "No such route."));
  next();
};

export const requireBlob: RequestHandler = (_req, _res, next) => {
  if (!env.blobToken) return next(new AppError("not_configured", "Direct uploads aren't set up on this server."));
  next();
};

/** A story's finished MP4 is free: making the story already counted as a run. */
export const limitReviewUploads: RequestHandler = (req, res, next) => {
  if (isReelPath(bodyOf<UploadBody>(res).payload.pathname)) return next();
  return limitRuns(req, res, next);
};

/** Counts the bytes as they arrive, since Content-Length can be absent or wrong. */
async function readForm(req: IncomingMessage): Promise<FormData> {
  const cap = PROXY_MAX_BYTES + FORM_OVERHEAD;
  if (Number(req.headers["content-length"] ?? 0) > cap) throw tooLarge();
  let size = 0;
  async function* capped() {
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.byteLength;
      if (size > cap) throw tooLarge();
      yield chunk;
    }
  }
  const stream = Readable.toWeb(Readable.from(capped())) as ReadableStream<Uint8Array>;
  try {
    return await new Response(stream, { headers: { "Content-Type": req.headers["content-type"] ?? "" } }).formData();
  } catch (error) {
    if (size > cap) throw tooLarge();
    throw new AppError("bad_request", "Attach a video file.", { cause: error });
  }
}
