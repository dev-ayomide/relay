import type { RequestHandler } from "express";
import { ok, signalOf } from "@/http";
import { paramsOf } from "@/middlewares";
import type { JobParams } from "./dto";
import type { JobsService } from "./service";

export class JobsController {
  constructor(private jobs: JobsService) {}

  get: RequestHandler = async (_req, res) => {
    ok(res, await this.jobs.get(paramsOf<JobParams>(res).id, signalOf(res)));
  };
}
