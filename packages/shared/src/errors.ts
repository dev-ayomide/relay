/** The error body every failed API request returns, as the browser reads it. */
export type ErrorCode =
  | "bad_request"
  | "unauthorized" // not signed in, or the session expired
  | "forbidden" // signed in, but not allowed (e.g. a request from another site)
  | "no_model" // no model provider has a key
  | "rate_limited" // our own per-visitor cap
  | "upstream" // a provider failed or returned something unusable
  | "internal" // a bug or unexpected failure on our side
  | "timeout"
  | "blocked_url" // SSRF guard
  | "not_found"
  | "not_configured"; // a feature whose key is missing

export type ErrorBody = { error: { code: ErrorCode; message: string; retryable: boolean } };
