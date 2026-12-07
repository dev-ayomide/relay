import { randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { logger, requestContext } from "@/config/logger";

export const requestLogger: RequestHandler = (req, res, next) => {
  const requestId = req.get("fly-request-id") ?? randomUUID();
  const started = Date.now();
  // Never the query string: OAuth callbacks carry login codes in it.
  const path = req.path;
  res.set("X-Request-Id", requestId);

  requestContext.run({ requestId }, () => {
    res.once("close", () => {
      const outcome = res.writableFinished ? res.statusCode : "disconnected";
      requestContext.run({ requestId }, () => logger.info(`${req.method} ${path} ${outcome}`, { ms: Date.now() - started }));
    });
    next();
  });
};
