import { describe, expect, it } from "vitest";
import { AppError, errorDetails, toAppError } from "./errors";

describe("toAppError", () => {
  it("passes AppErrors through", () => {
    const error = new AppError("blocked_url", "Nope.");
    expect(toAppError(error)).toBe(error);
    expect(error.status).toBe(400);
    expect(error.toBody()).toEqual({ error: { code: "blocked_url", message: "Nope.", retryable: false } });
  });

  it("never echoes unknown errors to the visitor", () => {
    const out = toAppError(new Error("ECONNREFUSED 10.0.0.3 with key sk-secret"));
    expect(JSON.stringify(out.toBody())).not.toMatch(/secret|10\.0\.0\.3/);
    expect(out).toMatchObject({ code: "internal", status: 500, retryable: true });
  });

  it("treats aborts and timeouts as retryable timeouts", () => {
    expect(toAppError(new DOMException("aborted", "AbortError"))).toMatchObject({ code: "timeout", status: 504, retryable: true });
  });
});

describe("errorDetails", () => {
  it("logs the cause but not a provider error's prompts or headers", () => {
    const provider = Object.assign(new Error("429 from provider"), { statusCode: 429, requestBodyValues: "private prompt", responseHeaders: "token" });
    const text = JSON.stringify(errorDetails(new AppError("upstream", "Try again.", { cause: provider })));
    expect(text).toContain("429 from provider");
    expect(text).not.toMatch(/private prompt|token/);
  });
});
