/**
 * One error type for everything Relay's server can fail at. `message` is always safe to show a
 * visitor (no keys, no provider internals); `cause` keeps the original for the server log.
 */
export type ErrorCode =
  | "bad_request"
  | "no_model" // no model provider has a key
  | "rate_limited" // our own per-visitor cap
  | "upstream" // a provider failed or returned something unusable
  | "timeout"
  | "blocked_url" // SSRF guard
  | "not_found"
  | "not_configured"; // a feature whose key is missing

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  no_model: 503,
  rate_limited: 429,
  upstream: 502,
  timeout: 504,
  blocked_url: 400,
  not_found: 404,
  not_configured: 503,
};

export class RelayError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly retryable: boolean;

  constructor(code: ErrorCode, message: string, opts: { cause?: unknown; retryable?: boolean } = {}) {
    super(message, { cause: opts.cause });
    this.name = "RelayError";
    this.code = code;
    this.status = STATUS[code];
    this.retryable = opts.retryable ?? (code === "upstream" || code === "timeout");
  }
}

export type ErrorBody = { error: { code: ErrorCode; message: string; retryable: boolean } };

/** Turn anything thrown into a visitor-safe message. Unknown errors are logged, never echoed. */
export function toPublicError(e: unknown): ErrorBody["error"] {
  if (e instanceof RelayError) return { code: e.code, message: e.message, retryable: e.retryable };
  if (isAbort(e)) return { code: "timeout", message: "That took too long and was stopped. Try again.", retryable: true };
  console.error("[relay] unexpected error", e);
  return { code: "upstream", message: "Something went wrong on our side. Try again in a moment.", retryable: true };
}

export function errorResponse(e: unknown, headers?: HeadersInit): Response {
  const error = toPublicError(e);
  const status = e instanceof RelayError ? e.status : error.code === "timeout" ? 504 : 500;
  return Response.json({ error } satisfies ErrorBody, { status, headers });
}

export function isAbort(e: unknown) {
  return e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");
}

/** `fetch` that fails with a RelayError carrying a readable message instead of a raw network error. */
export async function fetchOrThrow(provider: string, input: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
  const { timeoutMs = 30_000, signal, ...rest } = init;
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let res: Response;
  try {
    res = await fetch(input, { ...rest, signal: combined });
  } catch (e) {
    if (timeout.aborted) throw new RelayError("timeout", `${provider} didn't answer in time.`, { cause: e });
    if (signal?.aborted) throw e; // the caller stopped; let it propagate as an abort
    throw new RelayError("upstream", `Couldn't reach ${provider}.`, { cause: e });
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error(`[relay] ${provider} ${res.status}`, body.slice(0, 500));
    if (res.status === 429) throw new RelayError("upstream", `${provider} is rate-limiting us. Try again in a minute.`, { retryable: true });
    if (res.status === 401 || res.status === 403) throw new RelayError("not_configured", `${provider} rejected our key.`, { retryable: false });
    throw new RelayError("upstream", `${provider} returned an error (${res.status}).`);
  }
  return res;
}
