import { config, type Channel } from "../config.js";
import { createLogger } from "../logger.js";
import type { NotificationEvent } from "../types.js";

function randomBetween(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min + 1));
}

// Pretends to hand a notification off to a real provider. It waits a random
// amount of time and fails a configurable fraction of the time so the retry and
// dead-letter paths have something to react to. Nothing actually leaves the box.
export async function mockDeliver(
  channel: Channel,
  event: NotificationEvent,
): Promise<void> {
  const cfg = config.channels[channel];
  const log = createLogger(channel);

  const latency = randomBetween(cfg.minLatencyMs, cfg.maxLatencyMs);
  await new Promise((resolve) => setTimeout(resolve, latency));

  if (Math.random() < cfg.failureRate) {
    throw new Error(`simulated ${channel} provider error`);
  }

  log.info("would deliver", {
    id: event.id,
    to: event.recipient,
    body: event.message,
    latencyMs: latency,
    attempt: event.attempt,
  });
}
