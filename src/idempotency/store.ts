import type { Channel } from "../config.js";

export interface IdempotencyStore {
  reserve: (key: string) => boolean;
  release: (key: string) => void;
}

// The dedupe key is the pair the guarantee is stated in terms of: a given
// notification, delivered on a given channel, should only succeed once.
export function dedupeKey(id: string, channel: Channel): string {
  return `${id}:${channel}`;
}

// An in-memory record of which deliveries are in progress or already done.
//
// `reserve` does an atomic check-and-claim: it returns true only for the first
// caller to see a key, so two copies of the same message arriving at once
// (prefetch lets a consumer hold several) can't both slip through. A key stays
// claimed forever once delivered; a failed delivery calls `release` so the
// retry is free to try again.
//
// Deliberately simple: each consumer process owns its own store, so channels
// share no state, and it resets on restart - fine for a demo, and the trade-off
// is called out in the README.
export function createIdempotencyStore(): IdempotencyStore {
  const claimed = new Set<string>();
  return {
    reserve: (key) => {
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    },
    release: (key) => {
      claimed.delete(key);
    },
  };
}
