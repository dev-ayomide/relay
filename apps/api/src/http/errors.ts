import type { ErrorBody, ErrorCode } from "@relay/shared/errors";
import { APICallError, RetryError } from "ai";
import { logger } from "@/config/logger";

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  blocked_url: 400,
  not_found: 404,
  rate_limited: 429,
  internal: 500,
  upstream: 502,
  no_model: 503,
  not_configured: 503,
  timeout: 504,
};

const RETRYABLE: ReadonlySet<ErrorCode> = new Set(["internal", "upstream", "timeout"]);

/** An expected failure. `message` is shown to the visitor; `cause` only reaches the logs. */
export class AppError extends Error {
  readonly status: number;
  readonly retryable: boolean;

  constructor(
    readonly code: ErrorCode,
    message: string,
    opts: { cause?: unknown; retryable?: boolean } = {},
  ) {
    super(message, { cause: opts.cause });
    this.name = "AppError";
    this.status = STATUS[code];
    this.retryable = opts.retryable ?? RETRYABLE.has(code);
  }

  toBody(): ErrorBody {
    return { error: { code: this.code, message: this.message, retryable: this.retryable } };
  }
}

export const isAbort = (e: unknown) => e instanceof Error && (e.name === "AbortError" || e.name === "TimeoutError");

export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (isAbort(e)) return new AppError("timeout", "That took too long and was stopped. Try again.", { cause: e });
  if (APICallError.isInstance(e) || RetryError.isInstance(e)) return new AppError("upstream", "The AI model couldn't answer. Try again in a moment.", { cause: e });
  if (e instanceof URIError) return new AppError("bad_request", "That address isn't valid.", { cause: e });
  return new AppError("internal", "Something went wrong on our side. Try again in a moment.", { cause: e });
}

// Picks fields by name: provider errors also carry prompts, headers and tokens.
export function errorDetails(e: unknown, depth = 0): Record<string, unknown> {
  if (!(e instanceof Error)) return { message: String(e) };
  const { code, statusCode } = e as { code?: unknown; statusCode?: unknown };
  return { name: e.name, message: e.message, code, statusCode, cause: e.cause && depth < 3 ? errorDetails(e.cause, depth + 1) : undefined };
}

/** Log a failure once, where it's handled, and return its visitor-safe form. */
export function reportError(what: string, e: unknown): AppError {
  const error = toAppError(e);
  if (e instanceof Error && e.name === "AbortError") return error;
  const origin = error.cause instanceof Error ? error.cause : error;
  if (error.status >= 500) logger.error(what, { error: errorDetails(error), stack: origin.stack });
  else logger.warn(what, { error: errorDetails(error) });
  return error;
}
