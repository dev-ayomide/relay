import { customType } from "drizzle-orm/pg-core";

/** Postgres full-text vector. Always a generated column here, so it's never written. */
export const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });
