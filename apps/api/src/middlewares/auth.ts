import type { Request, RequestHandler, Response } from "express";
import { env } from "@/config/env";
import { cookieValue } from "@/http/cookies";
import { AppError } from "@/http/errors";
import type { Me } from "@/modules/auth/dto";
import { AuthService, SESSION_DAYS } from "@/modules/auth/service";

export const SESSION_COOKIE = "relay_session";

export const sessionTokenOf = (req: Request) => cookieValue(req.headers.cookie, SESSION_COOKIE);

const secure = () => (env.isProd ? "; Secure" : "");
export const sessionCookie = (token: string) => `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86_400}${secure()}`;
export const clearSessionCookie = () => `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure()}`;

const auth = new AuthService();

/** Looks up the session and keeps the user and workspace on res.locals. Everything else is a 401. */
export const requireUser: RequestHandler = async (req, res, next) => {
  const me = await auth.identify(sessionTokenOf(req));
  if (!me) return next(new AppError("unauthorized", "Sign in to continue."));
  res.locals.me = me;
  next();
};

/** For routes that check the session themselves (OAuth callbacks): the user, or undefined. */
export const currentUser = (req: Request) => auth.identify(sessionTokenOf(req));

export const meOf = (res: Response) => res.locals.me as Me;
export const workspaceIdOf = (res: Response) => meOf(res).workspace.id;

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Refuses state-changing requests from any page but the app's own. The session cookie is SameSite=Lax,
 * so this is a second guard, and it also stops a form on another site posting a sign-in.
 */
export const checkOrigin: RequestHandler = (req, _res, next) => {
  if (SAFE.has(req.method)) return next();
  const origin = req.get("origin");
  const allowed = [new URL(env.appUrl).origin, ...env.extraOrigins];
  if (!origin || !allowed.includes(origin)) return next(new AppError("forbidden", "This request didn't come from Relay, so it was refused."));
  next();
};
