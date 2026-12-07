import { index, integer, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const userRole = pgEnum("user_role", ["owner", "judge"]);

export const appUser = pgTable("app_user", {
  id: uuid().primaryKey().defaultRandom(),
  username: text().notNull().unique(),
  passwordHash: text().notNull(),
  role: userRole().notNull().default("judge"),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

/** Only the SHA-256 of the session token is stored, so a database leak can't sign anyone in. */
export const session = pgTable(
  "session",
  {
    id: uuid().primaryKey().defaultRandom(),
    tokenHash: text().notNull().unique(),
    userId: uuid()
      .notNull()
      .references(() => appUser.id, { onDelete: "cascade" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index().on(t.userId)],
);

export const workspace = pgTable("workspace", {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid()
    .notNull()
    .unique()
    .references(() => appUser.id, { onDelete: "cascade" }),
  timezone: text().notNull().default("UTC"),
  dailyBudgetCents: integer().notNull().default(200),
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
