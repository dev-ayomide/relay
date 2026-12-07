import type { RequestHandler } from "express";
import { ok } from "@/http";
import { bodyOf, meOf, paramsOf } from "@/middlewares";
import type { BlockEdit, BlockParams, ItemParams, MemoryAdd, MemoryEdit, MemoryParams } from "./dto";
import type { MemoryPanelService } from "./panel";

export class MemoryController {
  constructor(private panel: MemoryPanelService) {}

  show: RequestHandler = async (_req, res) => {
    ok(res, await this.panel.show(meOf(res), paramsOf<MemoryParams>(res).id));
  };

  editBlock: RequestHandler = async (_req, res) => {
    const { id, label } = paramsOf<BlockParams>(res);
    ok(res, await this.panel.editBlock(meOf(res), id, label, bodyOf<BlockEdit>(res).text));
  };

  add: RequestHandler = async (_req, res) => {
    ok(res, await this.panel.add(meOf(res), paramsOf<MemoryParams>(res).id, bodyOf<MemoryAdd>(res)));
  };

  edit: RequestHandler = async (_req, res) => {
    const { id, memoryId } = paramsOf<ItemParams>(res);
    ok(res, await this.panel.edit(meOf(res), id, memoryId, bodyOf<MemoryEdit>(res).text));
  };

  forget: RequestHandler = async (_req, res) => {
    const { id, memoryId } = paramsOf<ItemParams>(res);
    ok(res, await this.panel.forget(meOf(res), id, memoryId));
  };
}
