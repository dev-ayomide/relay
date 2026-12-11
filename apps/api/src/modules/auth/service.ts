import { AppError } from "@/http/errors";
import { DUMMY_HASH, hashToken, newSessionToken, verifyPassword } from "@/security/crypto";
import { loginLimiter } from "@/security/login-limit";
import type { LoginBody, Me } from "./dto";
import { AuthRepository } from "./repository";

export const SESSION_DAYS = 30;

/** The same words for every failed sign-in, so nobody can learn which usernames exist. */
const WRONG = "That username and password don't match.";

export class AuthService {
  constructor(private repository = new AuthRepository()) {}

  login = async ({ username, password }: LoginBody, ip: string) => {
    loginLimiter.check(ip, username);
    const user = await this.repository.userByName(username);
    // Always run scrypt, so a missing user takes as long as a wrong password.
    const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) {
      loginLimiter.fail(ip, username);
      throw new AppError("unauthorized", WRONG);
    }
    loginLimiter.succeed(ip, username);
    const { token, hash } = newSessionToken();
    await this.repository.createSession(user.id, hash, new Date(Date.now() + SESSION_DAYS * 86_400_000));
    return token;
  };

  logout = async (token: string | undefined) => {
    if (token) await this.repository.deleteSession(hashToken(token));
  };

  /** Who a session token belongs to, or undefined when it's unknown or expired. */
  setTimezone = async (me: Me, timezone: string) => {
    if (me.workspace.timezone !== timezone) await this.repository.setTimezone(me.workspace.id, timezone);
  };

  identify = async (token: string | undefined): Promise<Me | undefined> => {
    if (!token) return undefined;
    const row = await this.repository.bySession(hashToken(token));
    if (!row) return undefined;
    return { user: { id: row.id, username: row.username, role: row.role }, workspace: { id: row.workspaceId, timezone: row.timezone } };
  };
}
