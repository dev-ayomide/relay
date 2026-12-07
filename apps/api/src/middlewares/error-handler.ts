import type { ErrorRequestHandler, RequestHandler } from "express";
import { AppError, reportError } from "@/http/errors";

export const notFound: RequestHandler = (_req, _res, next) => next(new AppError("not_found", "No such route."));

export const errorHandler: ErrorRequestHandler = (err, req, res, next) => {
  const error = reportError(`${req.method} ${req.path} failed`, err);
  if (res.headersSent) return next(err);
  res.status(error.status).json(error.toBody());
};
