import { createApp } from "./app";
import { assertProductionEnv, env } from "./config/env";
import { logger } from "./config/logger";
import { closeDb } from "./db/client";
import { errorDetails } from "./http/errors";
import { runHub } from "./modules/agent/hub";
import { AgentService } from "./modules/agent/service";
import { memoryWorker } from "./modules/memory/background";
import { startJobs } from "./modules/schedule/jobs";
import { jobRunner } from "./modules/schedule/runner";
import { optional } from "./utils/attempt";

process.on("uncaughtException", (error) => {
  logger.error("Uncaught exception, shutting down", { error: errorDetails(error), stack: error.stack });
  process.exit(1);
});
// One run's stray promise shouldn't end everyone else's streams.
process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled rejection", { error: errorDetails(reason), stack: reason instanceof Error ? reason.stack : undefined });
});

assertProductionEnv();
// Runs live in this process, so any still marked running were cut off by a restart: carry them on.
if (env.databaseUrl)
  void optional("Resuming interrupted runs", async () => {
    const n = await new AgentService().resumeInterrupted();
    if (n) logger.warn(`Resumed ${n} interrupted run(s)`);
  });
// Posting, measuring and the rest of the background work: one timer, set for the next due job.
if (env.databaseUrl) startJobs();
const server = createApp().listen(env.port, "0.0.0.0", (err?: Error) => {
  if (err) throw err;
  logger.info(`API listening on :${env.port}`);
});

// On deploy, let running agent runs finish (Fly waits kill_timeout, 120 s), then close.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, async () => {
    server.close();
    server.closeIdleConnections();
    await Promise.all([runHub.drain(100_000), jobRunner.stop(100_000)]);
    // Notes and facts from the last replies; anything unfinished is picked up after the restart.
    await Promise.race([memoryWorker.idle(), new Promise((r) => setTimeout(r, 15_000))]);
    server.closeAllConnections();
    await closeDb();
    process.exit(0);
  });
}
