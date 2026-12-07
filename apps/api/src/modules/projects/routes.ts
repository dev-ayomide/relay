import { Router } from "express";
import { body, params } from "@/middlewares";
import { ProjectController } from "./controller";
import { createProjectBody, projectParams, updateProjectBody } from "./dto";
import { ProjectService } from "./service";

export const projectRoutes = () => {
  const controller = new ProjectController(new ProjectService());
  const router = Router();
  router.get("/projects", controller.list);
  router.post("/projects", body(createProjectBody, { maxBytes: 20_000, invalid: "That project couldn't be read." }), controller.create);
  router.patch("/projects/:id", params(projectParams), body(updateProjectBody, { maxBytes: 600_000, invalid: "That change couldn't be read." }), controller.update);
  router.delete("/projects/:id", params(projectParams), controller.remove);
  router.post("/projects/:id/threads", params(projectParams), controller.newThread);
  return router;
};
