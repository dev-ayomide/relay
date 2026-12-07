import { Router } from "express";
import { params, query, requireUser } from "@/middlewares";
import { ConnectController, popupErrorHandler } from "./controller";
import { callbackQuery, platformParams, startQuery } from "./dto";
import { ConnectService } from "./service";

/**
 * Mounted before the app-wide requireUser: the popup routes answer with a page, not JSON, even when
 * the user isn't signed in, and the OAuth callback checks the session itself.
 */
export const connectRoutes = () => {
  const controller = new ConnectController(new ConnectService());
  const router = Router();
  router.get("/connect", requireUser, controller.status);
  router.get("/connect/:platform/callback", params(platformParams), query(callbackQuery), controller.finish, popupErrorHandler);
  router.get("/connect/:platform", params(platformParams), query(startQuery), requireUser, controller.start, popupErrorHandler);
  router.delete("/connect/:platform", requireUser, params(platformParams), controller.disconnect);
  return router;
};
