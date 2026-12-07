import type { ErrorRequestHandler, RequestHandler, Response } from "express";
import { ok, reportError, signalOf } from "@/http";
import { paramsOf, queryOf } from "@/middlewares";
import type { CallbackQuery, PlatformParams, StartQuery } from "./dto";
import { failedPage, type ResultPage } from "./oauth";
import type { ConnectService } from "./service";

const sendPage = (res: Response, page: ResultPage) => {
  for (const c of page.cookies) res.append("Set-Cookie", c);
  res.status(page.status).set("Cache-Control", "no-store").type("html").send(page.html);
};

/** The login popup needs a page, not JSON, when something fails. */
export const popupErrorHandler: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  sendPage(res, failedPage(String(req.params.platform), reportError("Connecting an account failed", err)));
};

export class ConnectController {
  constructor(private connect: ConnectService) {}

  status: RequestHandler = async (req, res) => {
    const { status, cookies } = await this.connect.status(req.headers.cookie, signalOf(res));
    ok(res, status, cookies);
  };

  start: RequestHandler = async (req, res) => {
    const { platform } = paramsOf<PlatformParams>(res);
    const useLogin = queryOf<StartQuery>(res).login === "1";
    const result = await this.connect.start(platform, useLogin, req.headers.cookie, signalOf(res));
    if ("html" in result) return sendPage(res, result);
    for (const c of result.cookies) res.append("Set-Cookie", c);
    res.set("Cache-Control", "no-store").redirect(302, result.redirect);
  };

  finish: RequestHandler = async (req, res) => {
    const { platform } = paramsOf<PlatformParams>(res);
    sendPage(res, await this.connect.finish(platform, queryOf<CallbackQuery>(res), req.headers.cookie, signalOf(res)));
  };

  disconnect: RequestHandler = async (req, res) => {
    const { accounts, cookie } = this.connect.disconnect(paramsOf<PlatformParams>(res).platform, req.headers.cookie);
    ok(res, { accounts }, [cookie]);
  };
}
