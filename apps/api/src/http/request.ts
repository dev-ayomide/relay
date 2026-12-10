import type { Request, Response } from "express";

/** Who is calling, for the sign-in limits. */
export type Visitor = { ip: string };

/**
 * Requests arrive through the web app's proxy (Vercel sets x-forwarded-for itself), so the visitor
 * is its first entry. A caller going straight to the API host can fake it, which is why the sign-in
 * limits also cap each username however many IPs it's tried from.
 */
export const visitorOf = (req: Request): Visitor => ({
  ip: req.get("x-forwarded-for")?.split(",")[0]?.trim() || req.ip || "local",
});

/** Aborts when the visitor disconnects before the response is finished (Stop, closed tab). */
export function signalOf(res: Response): AbortSignal {
  const ctrl = new AbortController();
  res.once("close", () => {
    if (!res.writableFinished) ctrl.abort();
  });
  return ctrl.signal;
}
