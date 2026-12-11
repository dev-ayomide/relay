import { Router } from "express";
import { params } from "@/middlewares";
import { PostController } from "./controller";
import { postParams } from "./dto";
import { postService } from "./service";

export const postRoutes = () => {
  const controller = new PostController(postService);
  const router = Router();
  router.post("/posts/:id/cancel", params(postParams), controller.cancel);
  router.post("/posts/:id/send-now", params(postParams), controller.sendNow);
  return router;
};
