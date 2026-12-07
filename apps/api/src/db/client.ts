import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { env } from "@/config/env";
import { logger } from "@/config/logger";
import { AppError } from "@/http/errors";
import * as schema from "./schema";

let pool_: pg.Pool | undefined;
let orm: Database | undefined;

export type Database = NodePgDatabase<typeof schema>;
/** A transaction handle, usable wherever the database is. */
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** The shared Neon pool, opened on first use. Idle connections close quickly so Neon can scale to zero. */
export function pool(): pg.Pool {
  if (!env.databaseUrl) throw new AppError("not_configured", "The database isn't set up on this server.");
  if (!pool_) {
    pool_ = new pg.Pool({ connectionString: env.databaseUrl, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000 });
    // Neon drops idle connections when it suspends; the pool replaces them on the next query.
    pool_.on("error", (e) => logger.warn("Idle database connection closed", { detail: e.message }));
  }
  return pool_;
}
/** Drizzle over the shared pool. */
export function db(): Database {
  orm ??= drizzle(pool(), { schema, casing: "snake_case" });
  return orm;
}

export const closeDb = async () => {
  await pool_?.end();
  pool_ = undefined;
  orm = undefined;
};
