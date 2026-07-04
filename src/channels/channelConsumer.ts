import type { Channel } from "../config.js";
import { connect } from "../broker/connection.js";
import { workQueue } from "../broker/topology.js";
import { createLogger } from "../logger.js";
import type { NotificationEvent } from "../types.js";
import { mockDeliver } from "./mockChannel.js";

// Subscribes a single channel to its work queue and attempts delivery for every
// message. Happy path for now: acknowledge on success, drop on failure. The
// retry and dead-letter handling arrives in later steps.
export async function startConsumer(channel: Channel) {
  const log = createLogger(channel);
  const broker = await connect();
  const ch = broker.channel;

  await ch.prefetch(10);
  const queue = workQueue(channel);
  log.info("waiting for messages", { queue });

  await ch.consume(queue, async (msg) => {
    if (!msg) return;
    const event = JSON.parse(msg.content.toString()) as NotificationEvent;

    try {
      await mockDeliver(channel, event);
      log.info("delivered", { id: event.id, attempt: event.attempt });
      ch.ack(msg);
    } catch (err) {
      log.error("delivery failed", { id: event.id, error: (err as Error).message });
      ch.nack(msg, false, false);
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
