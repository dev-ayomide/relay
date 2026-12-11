import type { RequestHandler } from "express";
import { ok } from "@/http";
import { visitorOf } from "@/http/request";
import { bodyOf } from "@/middlewares";
import { clearSessionCookie, sessionCookie, sessionTokenOf, meOf } from "@/middlewares/auth";
import type { LoginBody, TimezoneBody } from "./dto";
import type { AuthService } from "./service";

export class AuthController {
  constructor(private auth: AuthService) {}

  login: RequestHandler = async (req, res) => {
    const token = await this.auth.login(bodyOf<LoginBody>(res), visitorOf(req).ip);
    const me = await this.auth.identify(token);
    ok(res, me, [sessionCookie(token)]);
  };

  logout: RequestHandler = async (req, res) => {
    await this.auth.logout(sessionTokenOf(req));
    ok(res, { ok: true }, [clearSessionCookie()]);
  };

  me: RequestHandler = (_req, res) => {
    ok(res, meOf(res));
  };

  /** The browser says which time zone the user is in, so times they give and read are theirs. */
  timezone: RequestHandler = async (_req, res) => {
    const me = meOf(res);
    const { timezone } = bodyOf<TimezoneBody>(res);
    await this.auth.setTimezone(me, timezone);
    ok(res, { ...me, workspace: { ...me.workspace, timezone } });
  };
}
