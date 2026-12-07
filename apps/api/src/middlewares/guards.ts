import type { RequestHandler } from "express";
import { hasModel } from "@/ai/models";
import { AppError } from "@/http/errors";
import { visitorOf } from "@/http/request";
import { takeRun } from "@/security/usage";

export const requireModel: RequestHandler = (_req, _res, next) => {
  if (!hasModel()) return next(new AppError("no_model", "No AI model is configured on this server."));
  next();
};

/** Counts the request against the visitor's limits. Goes after the validators. */
export const limitRuns: RequestHandler = (req, res, next) => {
  res.append("Set-Cookie", takeRun(visitorOf(req)));
  next();
};
