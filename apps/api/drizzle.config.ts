import { defineConfig } from "drizzle-kit";

// Migrations use the direct (unpooled) connection: the pooler can't run DDL reliably.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./drizzle",
  casing: "snake_case",
  dbCredentials: { url: process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? "" },
});
