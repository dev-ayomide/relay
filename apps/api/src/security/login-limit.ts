import { AppError } from "@/http/errors";

/**
 * Sign-in attempts, counted in memory (the API runs on one machine). Failures per username stop
 * password guessing against one login; attempts per IP stop one visitor trying many logins.
 */
const WINDOW_MS = 15 * 60_000;
export const LIMITS = { perUsername: 5, perIp: 30 };

class Window {
  private hits = new Map<string, number[]>();

  count(key: string, now: number) {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length) this.hits.set(key, recent);
    else this.hits.delete(key);
    return recent.length;
  }

  add(key: string, now: number) {
    this.hits.set(key, [...(this.hits.get(key) ?? []), now]);
    if (this.hits.size > 10_000) this.hits.clear(); // stay bounded under a flood
  }

  clear(key: string) {
    this.hits.delete(key);
  }
}

export class LoginLimiter {
  private ips = new Window();
  private names = new Window();

  constructor(private now = () => Date.now()) {}

  /** Throws when this IP or this username has had too many tries. Counts the attempt against the IP. */
  check(ip: string, username: string) {
    const now = this.now();
    if (this.ips.count(ip, now) >= LIMITS.perIp || this.names.count(username, now) >= LIMITS.perUsername)
      throw new AppError("rate_limited", "Too many sign-in attempts. Wait 15 minutes and try again.");
    this.ips.add(ip, now);
  }

  fail(_ip: string, username: string) {
    this.names.add(username, this.now());
  }

  succeed(username: string) {
    this.names.clear(username);
  }

  reset() {
    this.ips = new Window();
    this.names = new Window();
  }
}

export const loginLimiter = new LoginLimiter();
