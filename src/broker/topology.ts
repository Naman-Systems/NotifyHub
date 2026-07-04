import type { Channel as AmqpChannel } from "amqplib";

import { CHANNELS, type Channel } from "../config.js";

// Exchanges
export const WORK_EXCHANGE = "notify.work";
export const DLX_EXCHANGE = "notify.dlx";

// Queue name helpers - one set per notification channel.
export const workQueue = (channel: Channel) => `notify.work.${channel}`;
export const retryQueue = (channel: Channel) => `notify.retry.${channel}`;
export const dlqQueue = (channel: Channel) => `notify.dlq.${channel}`;

// Declares every exchange and queue the service relies on. Safe to call from
// any process - assertions are idempotent, so the API and each consumer can
// all run it on startup without stepping on each other.
export async function assertTopology(ch: AmqpChannel): Promise<void> {
  await ch.assertExchange(WORK_EXCHANGE, "direct", { durable: true });
  await ch.assertExchange(DLX_EXCHANGE, "direct", { durable: true });

  for (const channel of CHANNELS) {
    await ch.assertQueue(workQueue(channel), { durable: true });
    await ch.bindQueue(workQueue(channel), WORK_EXCHANGE, channel);

    // Failed messages wait here, then dead-letter straight back to the work
    // queue once their per-message TTL expires. That is what gives us the
    // backoff delay without blocking the consumer.
    await ch.assertQueue(retryQueue(channel), {
      durable: true,
      arguments: {
        "x-dead-letter-exchange": WORK_EXCHANGE,
        "x-dead-letter-routing-key": channel,
      },
    });

    await ch.assertQueue(dlqQueue(channel), { durable: true });
    await ch.bindQueue(dlqQueue(channel), DLX_EXCHANGE, channel);
  }
}
