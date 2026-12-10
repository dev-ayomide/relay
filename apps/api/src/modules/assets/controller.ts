import type { RequestHandler } from "express";
import { ok, signalOf } from "@/http";
import { bodyOf, meOf, paramsOf } from "@/middlewares";
import { AppError } from "@/http";
import { toContext } from "@/modules/agent/service";
import { ask } from "@/modules/agent/tools/content";
import { ProjectRepository } from "@/modules/projects/repository";
import type { Me } from "@relay/shared/workspace";
import type { AddAssetBody, AssetParams } from "./dto";
import type { AssetService } from "./service";

export class AssetController {
  constructor(
    private assets: AssetService,
    private projects = new ProjectRepository(),
  ) {}

  private project = async (me: Me, id: string) => {
    const row = await this.projects.get(me.workspace.id, id);
    if (!row) throw new AppError("not_found", "That project doesn't exist.");
    return toContext(row, {});
  };

  list: RequestHandler = async (_req, res) => {
    const p = await this.project(meOf(res), paramsOf<AssetParams>(res).id);
    ok(res, await this.assets.find(p, { limit: 50, shots: false }));
  };

  add: RequestHandler = async (_req, res) => {
    const p = await this.project(meOf(res), paramsOf<AssetParams>(res).id);
    const signal = signalOf(res);
    ok(res, await this.assets.addUpload(ask(signal), p, bodyOf<AddAssetBody>(res), signal));
  };
}
