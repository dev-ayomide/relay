import type { RequestHandler } from "express";
import { ok } from "@/http";
import { bodyOf, meOf, paramsOf } from "@/middlewares";
import type { ThreadParams, UpdateThreadBody } from "./dto";
import type { ThreadService } from "./service";

export class ThreadController {
  constructor(private threads: ThreadService) {}

  get: RequestHandler = async (_req, res) => {
    ok(res, await this.threads.get(meOf(res), paramsOf<ThreadParams>(res).id));
  };

  update: RequestHandler = async (_req, res) => {
    ok(res, await this.threads.rename(meOf(res), paramsOf<ThreadParams>(res).id, bodyOf<UpdateThreadBody>(res).title));
  };

  remove: RequestHandler = async (_req, res) => {
    ok(res, await this.threads.remove(meOf(res), paramsOf<ThreadParams>(res).id));
  };
}
