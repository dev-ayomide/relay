import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Sign-in and workspace isolation, against a real Postgres (the cloud session's local one, or any
 * DATABASE_URL). Skipped when no database is set, as in the deploy workflow.
 */
const hasDb = !!process.env.DATABASE_URL;
process.env.SESSION_SECRET ??= "test-secret-test-secret-test-secret-123";

describe.skipIf(!hasDb)("sign-in and workspaces", async () => {
  const { createApp } = await import("./app");
  const { db, closeDb } = await import("./db/client");
  const schema = await import("./db/schema");
  const { seed } = await import("./db/seed/index");
  const { loginLimiter } = await import("./security/login-limit");
  const { eq, inArray, sql } = await import("drizzle-orm");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");

  const tag = randomBytes(4).toString("hex");
  const alice = { username: `alice-${tag}`, password: "alice-password", role: "owner" as const };
  const bob = { username: `bob-${tag}`, password: "bob-password", role: "judge" as const };
  const account = { platform: "facebook" as const, externalId: `page-${tag}`, handle: "Test Page", token: `EAA-secret-${tag}` };
  const ORIGIN = "http://localhost:3000";

  let server: Server;
  let base: string;

  const call = async (path: string, init: RequestInit & { cookie?: string; json?: unknown; origin?: string | null } = {}) => {
    const { cookie, json, origin = ORIGIN, ...rest } = init;
    const headers: Record<string, string> = {};
    if (cookie) headers.cookie = cookie;
    if (origin) headers.origin = origin;
    if (json !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(`${base}/api${path}`, { ...rest, headers, body: json === undefined ? undefined : JSON.stringify(json) });
    return { status: res.status, body: await res.json().catch(() => null), setCookie: res.headers.get("set-cookie") };
  };
  const signIn = async (u: { username: string; password: string }) => {
    const r = await call("/auth/login", { method: "POST", json: { username: u.username, password: u.password } });
    expect(r.status).toBe(200);
    return r.setCookie!.split(";")[0];
  };
  const counts = async () => {
    const users = await db().select({ id: schema.appUser.id }).from(schema.appUser).where(inArray(schema.appUser.username, [alice.username, bob.username]));
    const ids = users.map((u) => u.id);
    const [row] = await db().execute<{ ws: number; projects: number; threads: number; accounts: number; links: number }>(sql`
      select (select count(*)::int from workspace where user_id in ${ids}) ws,
             (select count(*)::int from project p join workspace w on w.id = p.workspace_id where w.user_id in ${ids}) projects,
             (select count(*)::int from thread t join project p on p.id = t.project_id join workspace w on w.id = p.workspace_id where w.user_id in ${ids}) threads,
             (select count(*)::int from social_account where external_id = ${account.externalId}) accounts,
             (select count(*)::int from project_account pa join social_account s on s.id = pa.social_account_id where s.external_id = ${account.externalId}) links`).then((r) => r.rows);
    return { users: users.length, ...row };
  };

  beforeAll(async () => {
    await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server?.close();
    await db().delete(schema.appUser).where(inArray(schema.appUser.username, [alice.username, bob.username]));
    await db().delete(schema.socialAccount).where(eq(schema.socialAccount.externalId, account.externalId));
    await closeDb();
  });

  it("seeds twice without duplicating anything, and links the account to every login", async () => {
    await seed([alice, bob], [account]);
    const first = await counts();
    expect(first).toEqual({ users: 2, ws: 2, projects: 2, threads: 2, accounts: 1, links: 2 });
    await seed([alice, bob], [account]);
    expect(await counts()).toEqual(first);
  });

  it("stores social tokens encrypted", async () => {
    const [row] = await db().select().from(schema.socialAccount).where(eq(schema.socialAccount.externalId, account.externalId));
    expect(row.tokenEnc).not.toContain("EAA-secret");
  });

  it("says the same thing for a wrong password and an unknown user", async () => {
    loginLimiter.reset();
    const wrong = await call("/auth/login", { method: "POST", json: { username: alice.username, password: "nope-nope" } });
    const unknown = await call("/auth/login", { method: "POST", json: { username: `nobody-${tag}`, password: "nope-nope" } });
    expect(wrong.status).toBe(401);
    expect(unknown).toEqual({ ...wrong, setCookie: null });
    expect(wrong.setCookie).toBeNull();
  });

  it("sets a session cookie that is httpOnly, Lax and 30 days, and stores only its hash", async () => {
    loginLimiter.reset();
    const r = await call("/auth/login", { method: "POST", json: { username: alice.username, password: alice.password } });
    expect(r.setCookie).toMatch(/relay_session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=2592000/);
    const token = r.setCookie!.split(";")[0].split("=")[1];
    const stored = await db().select({ hash: schema.session.tokenHash }).from(schema.session).where(eq(schema.session.tokenHash, token));
    expect(stored).toHaveLength(0);
    expect((await call("/auth/me", { cookie: `relay_session=${token}` })).body.user.username).toBe(alice.username);
  });

  it("refuses an expired session, and a signed-out one", async () => {
    loginLimiter.reset();
    const cookie = await signIn(alice);
    expect((await call("/projects", { cookie })).status).toBe(200);
    const { hashToken } = await import("./security/crypto");
    await db()
      .update(schema.session)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.session.tokenHash, hashToken(cookie.split("=")[1])));
    expect((await call("/projects", { cookie })).status).toBe(401);

    const other = await signIn(alice);
    await call("/auth/logout", { method: "POST", cookie: other });
    expect((await call("/auth/me", { cookie: other })).status).toBe(401);
    expect((await call("/projects")).status).toBe(401);
  });

  it("hides another workspace's project and chats behind a 404", async () => {
    loginLimiter.reset();
    const a = await signIn(alice);
    const b = await signIn(bob);
    const [bobsProject] = (await call("/projects", { cookie: b })).body;
    const bobsThread = bobsProject.threads[0].id;
    expect((await call("/projects", { cookie: a })).body.map((p: { id: string }) => p.id)).not.toContain(bobsProject.id);
    expect((await call(`/projects/${bobsProject.id}`, { method: "PATCH", cookie: a, json: { name: "Mine now" } })).status).toBe(404);
    expect((await call(`/projects/${bobsProject.id}/threads`, { method: "POST", cookie: a })).status).toBe(404);
    expect((await call(`/threads/${bobsThread}`, { cookie: a })).status).toBe(404);
    expect((await call(`/threads/${bobsThread}`, { method: "DELETE", cookie: a })).status).toBe(404);
    expect((await call("/agent", { method: "POST", cookie: a, json: { threadId: bobsThread, message: { text: "hi" } } })).status).toBeOneOf([404, 503]);
    expect((await call(`/threads/${bobsThread}`, { cookie: b })).status).toBe(200);
  });

  it("limits sign-in attempts per username", async () => {
    loginLimiter.reset();
    for (let i = 0; i < 5; i++) expect((await call("/auth/login", { method: "POST", json: { username: bob.username, password: "wrong-pass" } })).status).toBe(401);
    const blocked = await call("/auth/login", { method: "POST", json: { username: bob.username, password: bob.password } });
    expect(blocked.status).toBe(429);
    loginLimiter.reset();
  });

  it("refuses state-changing requests from another origin, or with none", async () => {
    loginLimiter.reset();
    const cookie = await signIn(alice);
    expect((await call("/projects", { method: "POST", cookie, json: { name: "X" }, origin: "https://evil.example" })).status).toBe(403);
    expect((await call("/auth/login", { method: "POST", json: { username: alice.username, password: alice.password }, origin: null })).status).toBe(403);
    expect((await call("/projects", { cookie, origin: "https://evil.example" })).status).toBe(200); // reads are fine
  });
});
