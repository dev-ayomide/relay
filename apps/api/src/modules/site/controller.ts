import type { RequestHandler } from "express";
import { ok, signalOf } from "@/http";
import { bodyOf } from "@/middlewares";
import type { ReadBody } from "./dto";
import { brandFromSite } from "./service";

export class SiteController {
  read: RequestHandler = async (_req, res) => {
    ok(res, await brandFromSite(bodyOf<ReadBody>(res).url, signalOf(res)));
  };
}
