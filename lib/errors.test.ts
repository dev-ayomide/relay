import { describe, expect, it, vi } from "vitest";
import { errorResponse, RelayError, toPublicError } from "./errors";

describe("toPublicError", () => {
  it("passes RelayError messages through", () => {
    expect(toPublicError(new RelayError("rate_limited", "Slow down."))).toEqual({ code: "rate_limited", message: "Slow down.", retryable: false });
  });

  it("never echoes unknown errors to the visitor", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = toPublicError(new Error("ECONNREFUSED 10.0.0.3 with key sk-secret"));
    expect(out.message).not.toMatch(/secret|10\.0\.0\.3/);
    expect(out).toMatchObject({ code: "upstream", retryable: true });
    log.mockRestore();
  });

  it("treats aborts and timeouts as retryable timeouts", () => {
    expect(toPublicError(new DOMException("aborted", "AbortError"))).toMatchObject({ code: "timeout", retryable: true });
  });
});

describe("errorResponse", () => {
  it("maps codes to HTTP statuses with a JSON body", async () => {
    const res = errorResponse(new RelayError("blocked_url", "Nope."));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "blocked_url", message: "Nope.", retryable: false } });
  });
});
