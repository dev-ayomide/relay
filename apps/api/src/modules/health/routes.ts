import { Router } from "express";
import { HealthController } from "./controller";
import { HealthService } from "./service";

/** Fly polls /health, which never touches the database: polling Neon would stop it scaling to zero. */
export const healthRoutes = () => {
  const controller = new HealthController(new HealthService());
  const router = Router();
  router.get("/health", controller.live);
  router.get("/health/ready", controller.ready);
  return router;
};
