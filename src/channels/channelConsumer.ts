import { config, type Channel } from "../config.js";
import { connect } from "../broker/connection.js";
import { deadLetter, scheduleRetry } from "../broker/publisher.js";
import { workQueue } from "../broker/topology.js";
import { createIdempotencyStore, dedupeKey } from "../idempotency/store.js";
import { createLogger } from "../logger.js";
import { backoff, shouldDeadLetter } from "../retry/backoff.js";
import type { NotificationEvent } from "../types.js";
import { mockDeliver } from "./mockChannel.js";

// Subscribes a single channel to its work queue and attempts delivery for every
// message. On failure the event either goes back onto the retry queue with a
// backoff delay or, once it is out of attempts, is dropped (dead-letter routing
// is wired up in the next step).
export async function startConsumer(channel: Channel) {
  const log = createLogger(channel);
  const seen = createIdempotencyStore();
  const broker = await connect();
  const ch = broker.channel;

  await ch.prefetch(10);
  const queue = workQueue(channel);
  log.info("waiting for messages", { queue });

  await ch.consume(queue, async (msg) => {
    if (!msg) return;
    const event = JSON.parse(msg.content.toString()) as NotificationEvent;
    const key = dedupeKey(event.id, channel);

    if (!seen.reserve(key)) {
      log.info("duplicate, already handled - skipping", { id: event.id });
      ch.ack(msg);
      return;
    }

    try {
      await mockDeliver(channel, event);
      log.info("delivered", { id: event.id, attempt: event.attempt });
      ch.ack(msg);
    } catch (err) {
      const reason = (err as Error).message;
      seen.release(key);

      if (shouldDeadLetter(event.attempt, config.maxAttempts)) {
        deadLetter(ch, event, reason);
        log.error("out of attempts, sent to DLQ", {
          id: event.id,
          attempt: event.attempt,
          error: reason,
        });
        ch.ack(msg);
      } else {
        const delayMs = backoff(event.attempt);
        scheduleRetry(ch, event, delayMs, reason);
        log.warn("delivery failed, retry scheduled", {
          id: event.id,
          attempt: event.attempt,
          delayMs,
          error: reason,
        });
        ch.ack(msg);
      }
    }
  });

  return broker;
}

// Boots a channel as a standalone process and shuts it down cleanly on Ctrl-C.
export async function runChannel(channel: Channel): Promise<void> {
  const broker = await startConsumer(channel);
  const shutdown = async () => {
    await broker.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
