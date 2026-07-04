import { describe, expect, it } from "vitest";

import { createIdempotencyStore, dedupeKey } from "../src/idempotency/store.js";

describe("dedupeKey", () => {
  it("combines notification id and channel", () => {
    expect(dedupeKey("abc", "email")).toBe("abc:email");
  });

  it("keeps the same id on different channels distinct", () => {
    expect(dedupeKey("abc", "email")).not.toBe(dedupeKey("abc", "sms"));
  });
});

describe("createIdempotencyStore", () => {
  it("lets only the first caller claim a key", () => {
    const store = createIdempotencyStore();
    const key = dedupeKey("abc", "email");

    expect(store.reserve(key)).toBe(true);
    expect(store.reserve(key)).toBe(false);
  });

  it("allows a released key to be claimed again", () => {
    const store = createIdempotencyStore();
    const key = dedupeKey("abc", "email");

    store.reserve(key);
    store.release(key);
    expect(store.reserve(key)).toBe(true);
  });

  it("tracks keys independently", () => {
    const store = createIdempotencyStore();
    store.reserve(dedupeKey("abc", "email"));

    expect(store.reserve(dedupeKey("abc", "sms"))).toBe(true);
    expect(store.reserve(dedupeKey("xyz", "email"))).toBe(true);
  });
});
