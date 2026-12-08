import { logger } from "@/config/logger";
import { AppError } from "@/http/errors";

export type RequestOptions = RequestInit & { what?: string; timeoutMs?: number };

/** `fetch` with a timeout and readable network errors. Any HTTP status is returned as is. */
export async function request(provider: string, url: string, { what, timeoutMs = 30_000, signal, ...init }: RequestOptions = {}): Promise<Response> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const doing = what ? ` (${what})` : "";
  try {
    return await fetch(url, { ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (timeout.aborted) throw new AppError("timeout", `${provider} didn't answer in time${doing}.`, { cause: error });
    throw new AppError("upstream", `Couldn't reach ${provider}${doing}.`, { cause: error });
  }
}

/** `request` for providers without their own error format: any non-2xx status throws. */
export async function fetchOrThrow(provider: string, url: string, options: RequestOptions = {}): Promise<Response> {
  const res = await request(provider, url, options);
  if (res.ok) return res;
  return failed(provider, res);
}

/** Logs a non-2xx answer and throws the matching error. */
export async function failed(provider: string, res: Response): Promise<never> {
  const body = await res.text().catch(() => "");
  logger.warn(`${provider} answered ${res.status}`, { body: body.slice(0, 500) });
  if (res.status === 429) throw new AppError("upstream", `${provider} is rate-limiting us. Try again in a minute.`);
  if (res.status === 401 || res.status === 403) throw new AppError("not_configured", `${provider} rejected our key.`);
  throw new AppError("upstream", `${provider} returned an error (${res.status}).`);
}
