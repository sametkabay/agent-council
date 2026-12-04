import { describe, expect, it } from "vitest";
import { classifyFailure } from "./failureReason";

describe("classifyFailure", () => {
  it.each([
    ["HTTP 400: The model `evren/does-not-exist` does not exist", "model_not_found", 400],
    ["answer.1.5 failed: HTTP 400: {\"error\":{\"code\":\"invalid_request_error\"}}", "request_rejected", 400],
    ["answer.1.5 failed: HTTP 400: {\"error\":{\"code\":\"invalid_request_error\",\"message\":\"The model `x` does not exist\"}}", "model_not_found", 400],
    ["HTTP 400: model_not_found", "model_not_found", 400],
    ["HTTP 401: the provider rejected the API key", "key_rejected", 401],
    ["HTTP 403: forbidden", "key_rejected", 403],
    ["HTTP 404: no route", "endpoint_not_found", 404],
    ["HTTP 404: The model `evren/does-not-exist` does not exist", "model_not_found", 404],
    ["HTTP 404: {\"error\":{\"code\":\"model_not_found\"}}", "model_not_found", 404],
    ["HTTP 404: {\"error\":{\"type\":\"invalid_request_error\"}}", "endpoint_not_found", 404],
    ["HTTP 408: request timeout", "timeout", 408],
    ["HTTP 429: rate limit reached", "rate_limited", 429],
    ["HTTP 500: boom", "provider_error", 500],
    ["HTTP 503: overloaded", "provider_error", 503],
  ] as const)("reads %s as %s", (message, kind, status) => {
    expect(classifyFailure(message)).toEqual({ kind, status });
  });

  it("reads the failures the provider client writes without a status", () => {
    expect(classifyFailure("answer.1.0 failed: Timed out after 60s")).toEqual({ kind: "timeout", status: null });
    expect(classifyFailure("answer.1.0 failed: Network or CORS error")).toEqual({ kind: "network", status: null });
    expect(classifyFailure("Failed to fetch")).toEqual({ kind: "network", status: null });
    expect(classifyFailure("answer.1.0 failed: No API key for key-1")).toEqual({ kind: "key_missing", status: null });
  });

  it("a 400 that does not name the model is a rejected request, not a missing model (AGE-182)", () => {
    expect(classifyFailure("HTTP 400: max_tokens is too large for this context")).toEqual({ kind: "request_rejected", status: 400 });
    expect(classifyFailure("answer.1.0 failed: HTTP 400: {\"error\":{\"type\":\"invalid_request_error\",\"message\":\"max_tokens: 99999 > 8192\"}}")).toEqual({ kind: "request_rejected", status: 400 });
    expect(classifyFailure("HTTP 400: {\"error\":{\"code\":\"invalid_request_error\"}}")).toEqual({ kind: "request_rejected", status: 400 });
  });

  it("does not make up a cause: an unrelated status, or words it does not know, are unexpected", () => {
    expect(classifyFailure("HTTP 422: bad body")).toEqual({ kind: "other", status: 422 });
    expect(classifyFailure("quota exceeded")).toEqual({ kind: "other", status: null });
    expect(classifyFailure("")).toEqual({ kind: "other", status: null });
  });

  it("reads Zibby insufficient_credits (HTTP 402) with the /credits cue", () => {
    expect(
      classifyFailure("HTTP 402: Not enough Zibby credits for this call. Open Credits (/credits) to top up."),
    ).toEqual({ kind: "insufficient_credits", status: 402 });
    expect(classifyFailure("answer.1.0 failed: HTTP 402: insufficient_credits")).toEqual({
      kind: "insufficient_credits",
      status: 402,
    });
  });

  it("leaves a session spending cap 402 as other (not insufficient_credits)", () => {
    expect(classifyFailure("HTTP 402: This session hit the Zibby spending cap. Spent 10 of 10 credits this session.")).toEqual({
      kind: "other",
      status: 402,
    });
  });
});
