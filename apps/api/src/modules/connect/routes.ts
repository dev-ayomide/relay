import { Router } from "express";
import { params, query } from "@/middlewares";
import { ConnectController, popupErrorHandler } from "./controller";
import { callbackQuery, platformParams, startQuery } from "./dto";
import { ConnectService } from "./service";

export const connectRoutes = () => {
  const controller = new ConnectController(new ConnectService());
  const router = Router();
  router.get("/connect", controller.status);
  router.get("/connect/:platform", params(platformParams), query(startQuery), controller.start, popupErrorHandler);
  router.delete("/connect/:platform", params(platformParams), controller.disconnect);
  router.get("/connect/:platform/callback", params(platformParams), query(callbackQuery), controller.finish, popupErrorHandler);
  return router;
};
