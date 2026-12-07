import { Router } from "express";
import { body, limitRuns, requireModel } from "@/middlewares";
import { SiteController } from "./controller";
import { readBody } from "./dto";

export const siteRoutes = () => {
  const controller = new SiteController();
  const router = Router();
  router.post("/site", requireModel, body(readBody, { maxBytes: 2_000, invalid: "Enter a website address, like tempo.so." }), limitRuns, controller.read);
  return router;
};
