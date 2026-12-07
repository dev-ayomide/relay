import { pgEnum, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { appUser } from "./auth";

export const platform = pgEnum("platform", ["facebook", "instagram", "tiktok"]);

/**
 * One row per real account, shared by every login that uses it: TikTok can replace the refresh
 * token on each refresh, so two copies would soon disagree. Tokens are AES-256-GCM encrypted.
 */
export const socialAccount = pgTable(
  "social_account",
  {
    id: uuid().primaryKey().defaultRandom(),
    ownerId: uuid()
      .notNull()
      .references(() => appUser.id, { onDelete: "cascade" }),
    platform: platform().notNull(),
    externalId: text().notNull(),
    handle: text().notNull(),
    tokenEnc: text().notNull(),
    refreshEnc: text(),
    scopes: text(),
    expiresAt: timestamp({ withTimezone: true }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique().on(t.platform, t.externalId)],
);
