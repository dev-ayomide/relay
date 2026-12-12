import express, { Router } from "express";
import { checkOrigin, errorHandler, notFound, requestLogger, requireUser } from "@/middlewares";
import { agentRoutes } from "@/modules/agent/routes";
import { authRoutes } from "@/modules/auth/routes";
import { connectRoutes } from "@/modules/connect/routes";
import { healthRoutes } from "@/modules/health/routes";
import { inboxRoutes } from "@/modules/inbox/routes";
import { importRoutes } from "@/modules/import/routes";
import { jobsRoutes } from "@/modules/jobs/routes";
import { postRoutes } from "@/modules/posts/routes";
import { mediaRoutes } from "@/modules/media/routes";
import { assetRoutes } from "@/modules/assets/routes";
import { memoryRoutes } from "@/modules/memory/routes";
import { projectRoutes } from "@/modules/projects/routes";
import { siteRoutes } from "@/modules/site/routes";
import { threadRoutes } from "@/modules/threads/routes";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(healthRoutes());
  app.use(requestLogger);

  const api = Router();
  api.use(checkOrigin);
  // Open to signed-out visitors: sign-in, and account linking (it checks the session itself).
  api.use(authRoutes(), connectRoutes());
  // Everything else needs a signed-in user, and only sees that user's workspace.
  api.use(requireUser);
  api.use(projectRoutes(), memoryRoutes(), threadRoutes(), agentRoutes(), importRoutes(), siteRoutes(), mediaRoutes(), assetRoutes(), jobsRoutes(), postRoutes(), inboxRoutes());
  app.use("/api", api);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
