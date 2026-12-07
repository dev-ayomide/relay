import { Router } from "express";
import { body, params } from "@/middlewares";
import { MemoryController } from "./controller";
import { blockEditSchema, blockParams, itemParams, memoryAddSchema, memoryEditSchema, memoryParams } from "./dto";
import { MemoryPanelService } from "./panel";

export const memoryRoutes = () => {
  const controller = new MemoryController(new MemoryPanelService());
  const router = Router();
  const small = { maxBytes: 8_000, invalid: "That change couldn't be read." };
  router.get("/projects/:id/memory", params(memoryParams), controller.show);
  router.put("/projects/:id/memory/blocks/:label", params(blockParams), body(blockEditSchema, small), controller.editBlock);
  router.post("/projects/:id/memory", params(memoryParams), body(memoryAddSchema, small), controller.add);
  router.patch("/projects/:id/memory/:memoryId", params(itemParams), body(memoryEditSchema, small), controller.edit);
  router.delete("/projects/:id/memory/:memoryId", params(itemParams), controller.forget);
  return router;
};
