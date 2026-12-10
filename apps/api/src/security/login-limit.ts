import { AppError } from "@/http/errors";

/**
 * Sign-in attempts, counted in memory (the API runs on one machine). Failures per username and IP
 * stop one visitor guessing a password; a much higher ceiling per username stops guessing spread
 * over many IPs. Keeping the tight limit per IP means a stranger can't lock a judge out by
 * failing five times on purpose. Attempts per IP stop one visitor trying many logins.
 */
const WINDOW_MS = 15 * 60_000;
export const LIMITS = { perUserAndIp: 5, perUsername: 100, perIp: 30 };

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
  private pairs = new Window();

  constructor(private now = () => Date.now()) {}

  /** Throws when this IP or this username has had too many tries. Counts the attempt against the IP. */
  check(ip: string, username: string) {
    const now = this.now();
    if (this.ips.count(ip, now) >= LIMITS.perIp || this.pairs.count(`${username}|${ip}`, now) >= LIMITS.perUserAndIp || this.names.count(username, now) >= LIMITS.perUsername)
      throw new AppError("rate_limited", "Too many sign-in attempts. Wait 15 minutes and try again.");
    this.ips.add(ip, now);
  }

  fail(ip: string, username: string) {
    const now = this.now();
    this.names.add(username, now);
    this.pairs.add(`${username}|${ip}`, now);
  }

  succeed(ip: string, username: string) {
    this.names.clear(username);
    this.pairs.clear(`${username}|${ip}`);
  }

  reset() {
    this.ips = new Window();
    this.names = new Window();
    this.pairs = new Window();
  }
}

export const loginLimiter = new LoginLimiter();
