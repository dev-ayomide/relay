import { Router } from "express";
import { body, limitRuns, requireModel } from "@/middlewares";
import { AgentController } from "./controller";
import { runBody } from "./dto";
import { AgentService } from "./service";

export const agentRoutes = () => {
  const controller = new AgentController(new AgentService());
  const router = Router();
  router.post("/agent", requireModel, body(runBody, { maxBytes: 1_500_000, invalid: "The request was malformed." }), limitRuns, controller.run);
  return router;
};
