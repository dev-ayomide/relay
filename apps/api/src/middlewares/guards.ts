import type { RequestHandler } from "express";
import { hasModel } from "@/ai/models";
import { AppError } from "@/http/errors";
import { usage } from "@/security/usage";
import { meOf } from "./auth";

export const requireModel: RequestHandler = (_req, _res, next) => {
  if (!hasModel()) return next(new AppError("no_model", "No AI model is configured on this server."));
  next();
};

/** Counts the request against the signed-in user's limits. Goes after requireUser and the validators. */
export const limitRuns: RequestHandler = (_req, res, next) => {
  const { user } = meOf(res);
  usage.take(user.id, user.role);
  next();
};
