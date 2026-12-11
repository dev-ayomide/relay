import type { RequestHandler } from "express";
import { ok } from "@/http";
import { meOf, paramsOf } from "@/middlewares";
import type { PostParams } from "./dto";
import type { PostService } from "./service";

export class PostController {
  constructor(private posts: PostService) {}

  cancel: RequestHandler = async (_req, res) => {
    ok(res, await this.posts.cancel(meOf(res), paramsOf<PostParams>(res).id));
  };

  sendNow: RequestHandler = async (_req, res) => {
    ok(res, await this.posts.sendNow(meOf(res), paramsOf<PostParams>(res).id));
  };
}
