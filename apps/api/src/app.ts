import express, { Router } from "express";
import { errorHandler, notFound, requestLogger } from "@/middlewares";
import { agentRoutes } from "@/modules/agent/routes";
import { connectRoutes } from "@/modules/connect/routes";
import { healthRoutes } from "@/modules/health/routes";
import { jobsRoutes } from "@/modules/jobs/routes";
import { mediaRoutes } from "@/modules/media/routes";
import { siteRoutes } from "@/modules/site/routes";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(healthRoutes());
  app.use(requestLogger);

  const api = Router();
  api.use(agentRoutes(), siteRoutes(), mediaRoutes(), jobsRoutes(), connectRoutes());
  app.use("/api", api);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
