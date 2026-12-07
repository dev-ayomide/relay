import { Router } from "express";
import { body, params } from "@/middlewares";
import { ThreadController } from "./controller";
import { threadParams, updateThreadBody } from "./dto";
import { ThreadService } from "./service";

export const threadRoutes = () => {
  const controller = new ThreadController(new ThreadService());
  const router = Router();
  router.get("/threads/:id", params(threadParams), controller.get);
  router.patch("/threads/:id", params(threadParams), body(updateThreadBody, { maxBytes: 2_000, invalid: "Give the chat a name." }), controller.update);
  router.delete("/threads/:id", params(threadParams), controller.remove);
  return router;
};
