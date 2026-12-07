import { Router } from "express";
import { body, limitRuns } from "@/middlewares";
import { MediaController } from "./controller";
import { uploadBody } from "./dto";
import { MediaService } from "./service";
import { fallbackOnly, limitReviewUploads, requireBlob, videoUpload } from "./upload";

export const mediaRoutes = () => {
  const controller = new MediaController(new MediaService());
  const router = Router();
  router.get("/media", controller.limits);
  router.post("/media", fallbackOnly, limitRuns, videoUpload, controller.receive);
  router.post("/media/upload", requireBlob, body(uploadBody, { maxBytes: 20_000, invalid: "Bad upload request." }), limitReviewUploads, controller.authorizeUpload);
  return router;
};
