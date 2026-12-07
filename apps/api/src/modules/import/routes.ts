import { Router } from "express";
import { body } from "@/middlewares";
import { ImportController } from "./controller";
import { importBody } from "./dto";
import { ImportService } from "./service";

export const importRoutes = () => {
  const controller = new ImportController(new ImportService());
  const router = Router();
  router.post("/import", body(importBody, { maxBytes: 8_000_000, invalid: "That workspace couldn't be read." }), controller.run);
  return router;
};
