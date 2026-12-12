import type { RequestHandler } from "express";
import { ok } from "@/http";
import { bodyOf, meOf, paramsOf } from "@/middlewares";
import { wakeService } from "@/modules/wake/service";
import type { AnswerBody, SuggestionParams } from "./dto";
import { events } from "./events";
import type { InboxService } from "./service";

const HEARTBEAT_MS = 20_000;

export class InboxController {
  constructor(private inbox: InboxService) {}

  /** Live news for the open app (server-sent events). Nothing is replayed: a reconnect reloads the list. */
  events: RequestHandler = (req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write(": open\n\n");
    const beat = setInterval(() => res.write(": keep-alive\n\n"), HEARTBEAT_MS);
    const stop = events.subscribe(meOf(res).workspace.id, (e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
    req.once("close", () => {
      clearInterval(beat);
      stop();
    });
  };

  answer: RequestHandler = async (_req, res) => {
    ok(res, await this.inbox.answer(meOf(res), paramsOf<SuggestionParams>(res).id, bodyOf<AnswerBody>(res).to));
  };

  /** The demo control: an example signal for one of the user's projects, judged like any other. */
  example: RequestHandler = async (_req, res) => {
    const me = meOf(res);
    const projectId = paramsOf<SuggestionParams>(res).id;
    await this.inbox.ownProject(me, projectId);
    const sent = await wakeService.example(projectId);
    ok(res, { sent: sent.length > 0 });
  };
}
