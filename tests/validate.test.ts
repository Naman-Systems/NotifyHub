import { describe, expect, it } from "vitest";

import { validateNotifyRequest } from "../src/api/validate.js";

describe("validateNotifyRequest", () => {
  it("accepts a well-formed request", () => {
    const result = validateNotifyRequest({
      recipient: "a@b.com",
      message: "hi",
      channels: ["email", "sms"],
    });
    expect(result).toEqual({
      ok: true,
      value: { recipient: "a@b.com", message: "hi", channels: ["email", "sms"] },
    });
  });

  it("drops duplicate channels", () => {
    const result = validateNotifyRequest({
      recipient: "a@b.com",
      message: "hi",
      channels: ["email", "email", "push"],
    });
    expect(result.ok && result.value.channels).toEqual(["email", "push"]);
  });

  it("rejects an empty recipient", () => {
    const result = validateNotifyRequest({ recipient: "  ", message: "hi", channels: ["email"] });
    expect(result.ok).toBe(false);
  });

  it("rejects an unknown channel", () => {
    const result = validateNotifyRequest({
      recipient: "a@b.com",
      message: "hi",
      channels: ["carrier-pigeon"],
    });
    expect(result.ok).toBe(false);
  });

  it("rejects a non-object body", () => {
    expect(validateNotifyRequest(null).ok).toBe(false);
    expect(validateNotifyRequest("nope").ok).toBe(false);
  });

  it("rejects an empty channel list", () => {
    const result = validateNotifyRequest({ recipient: "a@b.com", message: "hi", channels: [] });
    expect(result.ok).toBe(false);
  });
});
