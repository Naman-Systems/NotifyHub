export interface BackoffOptions {
  baseMs?: number;
  factor?: number;
  maxMs?: number;
}

const DEFAULTS: Required<BackoffOptions> = {
  baseMs: 1000,
  factor: 2,
  maxMs: 60_000,
};

// How long to wait before the next try, given the attempt number that just
// failed (1-based). Attempt 1 -> 1s, attempt 2 -> 2s, attempt 3 -> 4s, capped
// at maxMs. Pure and deterministic so it can be unit tested on its own.
export function backoff(attempt: number, options: BackoffOptions = {}): number {
  const { baseMs, factor, maxMs } = { ...DEFAULTS, ...options };
  if (attempt < 1) throw new Error(`attempt must be >= 1, got ${attempt}`);
  const delay = baseMs * factor ** (attempt - 1);
  return Math.min(delay, maxMs);
}

// The routing decision on failure: has a message run out of attempts and so
// belongs in the dead-letter queue? Kept separate from the broker wiring so the
// rule is easy to test.
export function shouldDeadLetter(attempt: number, maxAttempts: number): boolean {
  return attempt >= maxAttempts;
}
