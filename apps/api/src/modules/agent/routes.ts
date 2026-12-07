import { Router } from "express";
import { body, limitRuns, params, requireModel } from "@/middlewares";
import { AgentController } from "./controller";
import { runBody, runParams } from "./dto";
import { AgentService } from "./service";

export const agentRoutes = () => {
  const controller = new AgentController(new AgentService());
  const router = Router();
  router.post("/agent", requireModel, body(runBody, { maxBytes: 64_000, invalid: "The request was malformed." }), limitRuns, controller.run);
  router.get("/runs/:id/stream", params(runParams), controller.stream);
  router.post("/runs/:id/stop", params(runParams), controller.stop);
  return router;
};
