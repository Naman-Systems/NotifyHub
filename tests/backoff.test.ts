import { describe, expect, it } from "vitest";

import { backoff, shouldDeadLetter } from "../src/retry/backoff.js";

describe("backoff", () => {
  it("doubles the delay on each successive failed attempt", () => {
    expect(backoff(1)).toBe(1000);
    expect(backoff(2)).toBe(2000);
    expect(backoff(3)).toBe(4000);
  });

  it("respects a custom base and factor", () => {
    expect(backoff(1, { baseMs: 500, factor: 3 })).toBe(500);
    expect(backoff(2, { baseMs: 500, factor: 3 })).toBe(1500);
  });

  it("never exceeds the configured ceiling", () => {
    expect(backoff(20, { maxMs: 8000 })).toBe(8000);
  });

  it("rejects attempt numbers below one", () => {
    expect(() => backoff(0)).toThrow();
  });
});

describe("shouldDeadLetter", () => {
  it("keeps retrying while attempts remain", () => {
    expect(shouldDeadLetter(1, 3)).toBe(false);
    expect(shouldDeadLetter(2, 3)).toBe(false);
  });

  it("dead-letters once the final attempt has failed", () => {
    expect(shouldDeadLetter(3, 3)).toBe(true);
    expect(shouldDeadLetter(4, 3)).toBe(true);
  });
});
