import type { RequestHandler } from "express";
import { ok } from "@/http";
import { bodyOf, meOf, paramsOf } from "@/middlewares";
import type { CreateProjectBody, ProjectParams, UpdateProjectBody } from "./dto";
import type { ProjectService } from "./service";

export class ProjectController {
  constructor(private projects: ProjectService) {}

  list: RequestHandler = async (_req, res) => {
    ok(res, await this.projects.list(meOf(res)));
  };

  create: RequestHandler = async (_req, res) => {
    ok(res, await this.projects.create(meOf(res), bodyOf<CreateProjectBody>(res)));
  };

  update: RequestHandler = async (_req, res) => {
    ok(res, await this.projects.update(meOf(res), paramsOf<ProjectParams>(res).id, bodyOf<UpdateProjectBody>(res)));
  };

  remove: RequestHandler = async (_req, res) => {
    ok(res, await this.projects.remove(meOf(res), paramsOf<ProjectParams>(res).id));
  };

  newThread: RequestHandler = async (_req, res) => {
    ok(res, await this.projects.newThread(meOf(res), paramsOf<ProjectParams>(res).id));
  };
}
