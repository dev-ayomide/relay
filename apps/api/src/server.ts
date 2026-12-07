import { createApp } from "./app";
import { assertProductionEnv, env } from "./config/env";
import { logger } from "./config/logger";
import { closeDb } from "./db/client";
import { errorDetails } from "./http/errors";

process.on("uncaughtException", (error) => {
  logger.error("Uncaught exception, shutting down", { error: errorDetails(error), stack: error.stack });
  process.exit(1);
});
// One run's stray promise shouldn't end everyone else's streams.
process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled rejection", { error: errorDetails(reason), stack: reason instanceof Error ? reason.stack : undefined });
});

assertProductionEnv();
const server = createApp().listen(env.port, "0.0.0.0", (err?: Error) => {
  if (err) throw err;
  logger.info(`API listening on :${env.port}`);
});

// On deploy, let running agent streams finish (Fly waits kill_timeout).
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
    server.closeIdleConnections();
  });
}
