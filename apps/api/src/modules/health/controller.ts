import type { RequestHandler } from "express";
import { ok } from "@/http";
import type { HealthService } from "./service";

export class HealthController {
  constructor(private health: HealthService) {}

  live: RequestHandler = (_req, res) => {
    ok(res, { status: "ok" });
  };

  ready: RequestHandler = async (_req, res) => {
    ok(res, await this.health.ready());
  };
}
