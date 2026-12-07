import { Router } from "express";
import { params } from "@/middlewares";
import { JobsController } from "./controller";
import { jobParams } from "./dto";
import { JobsService } from "./service";

export const jobsRoutes = () => {
  const controller = new JobsController(new JobsService());
  const router = Router();
  router.get("/jobs/:id", params(jobParams), controller.get);
  return router;
};
