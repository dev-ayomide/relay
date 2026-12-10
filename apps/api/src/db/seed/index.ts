import { asc, eq } from "drizzle-orm";
import { SAMPLE_PROFILES } from "@relay/shared/sample";
import { db } from "@/db/client";
import { appUser, project, workspace } from "@/db/schema";
import { SocialRepository, type NewAccount } from "@/modules/connect/repository";
import { ProjectRepository } from "@/modules/projects/repository";
import { ThreadRepository } from "@/modules/threads/repository";
import { hashPassword } from "@/security/crypto";

export type SeedLogin = { username: string; password: string; role: "owner" | "judge" };

/**
 * SEED_LOGINS: `username:password` or `username:password:role`, one per line, or comma-separated on
 * one line (role is owner or judge; judge when left out). Passwords may contain ":", and "," when
 * the entries are on separate lines.
 */
export function parseLogins(raw = ""): SeedLogin[] {
  return raw
    // One per line; commas separate entries only when there are no line breaks, so a password may hold a comma.
    .split(raw.includes("\n") ? "\n" : ",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const first = entry.indexOf(":");
      if (first < 1) throw new Error("Each SEED_LOGINS entry needs a username and password, as username:password[:role].");
      const username = entry.slice(0, first).trim().toLowerCase();
      let password = entry.slice(first + 1);
      let role: SeedLogin["role"] = "judge";
      const m = password.match(/:(owner|judge)$/);
      if (m) {
        role = m[1] as SeedLogin["role"];
        password = password.slice(0, -m[0].length);
      }
      if (password.length < 8) throw new Error(`The password for ${username} is shorter than 8 characters.`);
      return { username, password, role };
    });
}

const projects = new ProjectRepository();
const threads = new ThreadRepository();
const social = new SocialRepository();

/** The example project every seeded login starts with, and its first chat. */
async function createExample(workspaceId: string) {
  const p = await projects.create(workspaceId, {
    name: "Tempo",
    url: "tempo.so",
    tagline: SAMPLE_PROFILES.tempo.tagline,
    color: "#FF6B3D",
    profile: SAMPLE_PROFILES.tempo,
    goals: { aims: ["Get discovered (reach & followers)", "Drive sign‑ups (clicks to your site)"], perWeek: 5 },
  });
  await threads.create(p.id);
  return p.id;
}

/** Creates or updates one login and its workspace. A new workspace gets the example project. */
async function upsertLogin(l: SeedLogin) {
  const passwordHash = await hashPassword(l.password);
  const [user] = await db()
    .insert(appUser)
    .values({ username: l.username, passwordHash, role: l.role })
    .onConflictDoUpdate({ target: appUser.username, set: { passwordHash, role: l.role } })
    .returning({ id: appUser.id });
  await db().insert(workspace).values({ userId: user.id }).onConflictDoNothing();
  const [ws] = await db().select({ id: workspace.id }).from(workspace).where(eq(workspace.userId, user.id));
  const existing = await db().select({ id: project.id }).from(project).where(eq(project.workspaceId, ws.id)).limit(1);
  if (!existing.length) await createExample(ws.id);
  return { userId: user.id, workspaceId: ws.id };
}

/** The login's oldest project: the example one, unless they deleted it. */
async function exampleProject(workspaceId: string) {
  const [p] = await db().select({ id: project.id }).from(project).where(eq(project.workspaceId, workspaceId)).orderBy(asc(project.createdAt)).limit(1);
  return p?.id;
}

/**
 * Creates every login (safe to run again: passwords and roles are updated, nothing is duplicated)
 * and links the given accounts to each login's example project. The accounts belong to the first
 * owner, and all logins share their rows.
 */
export async function seed(logins: SeedLogin[], accounts: NewAccount[]) {
  if (!logins.length) throw new Error("No logins to create.");
  const made = [];
  for (const l of logins) made.push({ ...l, ...(await upsertLogin(l)) });
  const owner = made.find((m) => m.role === "owner") ?? made[0];
  const linked: string[] = [];
  for (const a of accounts) {
    const id = await social.upsert(owner.userId, a);
    for (const m of made) {
      const p = await exampleProject(m.workspaceId);
      if (p) await social.link(p, id, a.platform);
    }
    linked.push(`${a.platform} (${a.handle})`);
  }
  return { users: made.map((m) => `${m.username} (${m.role})`), linked };
}

/** Puts one login's workspace back to the example project with the accounts linked. */
export async function resetLogin(username: string, accounts: NewAccount[]) {
  const [user] = await db().select({ id: appUser.id }).from(appUser).where(eq(appUser.username, username.toLowerCase()));
  if (!user) throw new Error(`No login called ${username}.`);
  const [ws] = await db().select({ id: workspace.id }).from(workspace).where(eq(workspace.userId, user.id));
  await db().delete(project).where(eq(project.workspaceId, ws.id));
  const p = await createExample(ws.id);
  for (const a of accounts) {
    const id = await social.upsert(user.id, a);
    await social.link(p, id, a.platform);
  }
  return p;
}
