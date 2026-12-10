import { Router } from "express";
import { body, limitRuns, params } from "@/middlewares";
import { AssetController } from "./controller";
import { addAssetBody, assetParams } from "./dto";
import { AssetService } from "./service";

export const assetRoutes = () => {
  const controller = new AssetController(new AssetService());
  const router = Router();
  router.get("/projects/:id/assets", params(assetParams), controller.list);
  router.post("/projects/:id/assets", params(assetParams), body(addAssetBody, { maxBytes: 4_000, invalid: "That upload couldn't be read." }), limitRuns, controller.add);
  return router;
};
