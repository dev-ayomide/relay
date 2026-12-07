import type { RequestHandler, Response } from "express";
import { AppError, ok } from "@/http";
import { bodyOf, meOf, paramsOf } from "@/middlewares";
import type { RunBody, RunParams } from "./dto";
import { runHub, type LiveRun } from "./hub";
import type { AgentService } from "./service";

/** Proxies drop a stream that's silent for too long; tools can be quiet for a minute or more. */
const HEARTBEAT_MS = 20_000;

/**
 * Sends a run as server-sent events: a header event, every chunk so far, then the rest live.
 * The browser leaving only ends this subscription, never the run.
 */
function follow(res: Response, run: LiveRun) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
    "X-Run-Id": run.id,
  });
  const send = (data: unknown) => res.write(`data: ${JSON.stringify(data)}\n\n`);
  send(run.header);
  const beat = setInterval(() => res.write(": keep-alive\n\n"), HEARTBEAT_MS);
  const stop = runHub.subscribe(run, (chunk) => {
    if (chunk) return void send(chunk);
    clearInterval(beat);
    res.end("data: [DONE]\n\n");
  });
  res.once("close", () => {
    clearInterval(beat);
    stop();
  });
}

export class AgentController {
  constructor(private agent: AgentService) {}

  run: RequestHandler = async (_req, res) => {
    follow(res, await this.agent.start(bodyOf<RunBody>(res), meOf(res)));
  };

  /** Reconnect to a run that's still going (or just finished). */
  stream: RequestHandler = (_req, res) => {
    follow(res, this.liveRun(res));
  };

  stop: RequestHandler = async (_req, res) => {
    await this.agent.stop(this.liveRun(res));
    ok(res, { stopped: true });
  };

  private liveRun(res: Response) {
    const run = runHub.get(paramsOf<RunParams>(res).id, meOf(res).workspace.id);
    if (!run) throw new AppError("not_found", "That run has finished. Reload the chat to see it.");
    return run;
  }
}
