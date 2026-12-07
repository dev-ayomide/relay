import type { Request, Response } from "express";

/** Who is calling, as far as the usage caps and the accounts cookie need to know. */
export type Visitor = { ip: string; cookie: string | undefined };

/**
 * Requests arrive through the web app's proxy, so the visitor is the first x-forwarded-for entry.
 * A direct caller can fake it; it only feeds the soft per-minute cap.
 */
export const visitorOf = (req: Request): Visitor => ({
  ip: req.get("x-forwarded-for")?.split(",")[0]?.trim() || req.ip || "local",
  cookie: req.headers.cookie,
});

/** Aborts when the visitor disconnects before the response is finished (Stop, closed tab). */
export function signalOf(res: Response): AbortSignal {
  const ctrl = new AbortController();
  res.once("close", () => {
    if (!res.writableFinished) ctrl.abort();
  });
  return ctrl.signal;
}
