import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

/**
 * Applies pending migrations over the direct (unpooled) connection. Migrations must keep the running
 * version working: the web app and API deploy separately.
 */
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL_UNPOOLED (or DATABASE_URL) to run migrations.");

// apps/api/drizzle, from src/db/migrate.ts in development or from the bundled dist/migrate.js.
const folder = ["../../drizzle", "../drizzle"].map((p) => fileURLToPath(new URL(p, import.meta.url))).find((p) => existsSync(`${p}/meta/_journal.json`));
if (!folder) throw new Error("Can't find the migrations folder.");

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await migrate(drizzle(client), { migrationsFolder: folder });
  process.stdout.write("Migrations applied.\n");
} finally {
  await client.end();
}
