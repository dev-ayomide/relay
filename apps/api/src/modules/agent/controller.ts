import { pipeUIMessageStreamToResponse } from "ai";
import type { RequestHandler } from "express";
import { signalOf } from "@/http";
import { bodyOf } from "@/middlewares";
import { readAccounts } from "@/security/session";
import type { RunBody } from "./dto";
import type { AgentService } from "./service";

export class AgentController {
  constructor(private agent: AgentService) {}

  run: RequestHandler = async (req, res) => {
    const stream = await this.agent.run(bodyOf<RunBody>(res), readAccounts(req.headers.cookie), signalOf(res));
    pipeUIMessageStreamToResponse({ response: res, stream });
  };
}
