import express, { type RequestHandler, type Response } from "express";
import { z } from "zod";
import { AppError } from "@/http/errors";

type BodyOptions = { maxBytes: number; invalid: string };

const bad = (message: string, cause?: unknown) => new AppError("bad_request", message, { cause });

/** Reads a JSON body up to `maxBytes`, validates it, and keeps the result for `bodyOf`. */
export function body<T extends z.ZodType>(schema: T, { maxBytes, invalid }: BodyOptions): RequestHandler {
  const parseJson = express.json({ limit: maxBytes, type: () => true });
  return (req, res, next) =>
    parseJson(req, res, (err?: unknown) => {
      if (err) return next(bad((err as { status?: number }).status === 413 ? "This request is too large. Start a new chat." : invalid));
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return next(bad(invalid, z.prettifyError(parsed.error)));
      res.locals.body = parsed.data;
      next();
    });
}

const part =
  (name: "params" | "query") =>
  <T extends z.ZodType>(schema: T): RequestHandler =>
  (req, res, next) => {
    const parsed = schema.safeParse(req[name]);
    if (!parsed.success) return next(bad(parsed.error.issues[0]?.message ?? "The request was malformed."));
    res.locals[name] = parsed.data;
    next();
  };
export const params = part("params");
export const query = part("query");

export const bodyOf = <T>(res: Response) => res.locals.body as T;
export const paramsOf = <T>(res: Response) => res.locals.params as T;
export const queryOf = <T>(res: Response) => res.locals.query as T;
