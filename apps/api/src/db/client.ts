import pg from "pg";
import { env } from "@/config/env";
import { logger } from "@/config/logger";
import { AppError } from "@/http/errors";

let pool: pg.Pool | undefined;

/** The shared Neon pool, opened on first use. Idle connections close quickly so Neon can scale to zero. */
export function db(): pg.Pool {
  if (!env.databaseUrl) throw new AppError("not_configured", "The database isn't set up on this server.");
  if (!pool) {
    pool = new pg.Pool({ connectionString: env.databaseUrl, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
    // Neon drops idle connections when it suspends; the pool replaces them on the next query.
    pool.on("error", (e) => logger.warn("Idle database connection closed", { detail: e.message }));
  }
  return pool;
}

export const closeDb = () => pool?.end();
