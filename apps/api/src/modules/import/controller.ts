import type { RequestHandler } from "express";
import { ok } from "@/http";
import { bodyOf, meOf } from "@/middlewares";
import type { ImportBody } from "./dto";
import type { ImportService } from "./service";

export class ImportController {
  constructor(private imports: ImportService) {}

  run: RequestHandler = async (_req, res) => {
    ok(res, await this.imports.run(meOf(res), bodyOf<ImportBody>(res)));
  };
}
