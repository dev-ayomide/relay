import { Router } from "express";
import { body, requireUser } from "@/middlewares";
import { AuthController } from "./controller";
import { loginBody, timezoneBody } from "./dto";
import { AuthService } from "./service";

export const authRoutes = (auth = new AuthService()) => {
  const controller = new AuthController(auth);
  const router = Router();
  router.post("/auth/login", body(loginBody, { maxBytes: 2_000, invalid: "Enter a username and password." }), controller.login);
  router.post("/auth/logout", controller.logout);
  router.get("/auth/me", requireUser, controller.me);
  router.put("/auth/timezone", requireUser, body(timezoneBody, { maxBytes: 500, invalid: "That isn't a time zone." }), controller.timezone);
  return router;
};
