import type { RequestHandler } from "express";
import { ok, signalOf } from "@/http";
import { bodyOf } from "@/middlewares";
import type { UploadBody } from "./dto";
import type { MediaService } from "./service";
import { videoOf } from "./upload";

export class MediaController {
  constructor(private media: MediaService) {}

  limits: RequestHandler = (_req, res) => {
    ok(res, this.media.limits());
  };

  receive: RequestHandler = async (_req, res) => {
    ok(res, await this.media.receive(videoOf(res), signalOf(res)));
  };

  authorizeUpload: RequestHandler = async (req, res) => {
    ok(res, await this.media.authorizeUpload(bodyOf<UploadBody>(res), req));
  };
}
