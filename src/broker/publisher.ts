import { randomUUID } from "node:crypto";

import type { Channel as AmqpChannel } from "amqplib";

import type { Channel } from "../config.js";
import type { NotificationEvent } from "../types.js";
import { DLX_EXCHANGE, retryQueue, WORK_EXCHANGE } from "./topology.js";

interface PublishInput {
  recipient: string;
  message: string;
  channel: Channel;
  id?: string;
}

// Publishes one notification event onto the work exchange, routed to the queue
// for its channel. Returns the event so callers know the id that was assigned.
export function publishNotification(
  ch: AmqpChannel,
  input: PublishInput,
): NotificationEvent {
  const event: NotificationEvent = {
    id: input.id ?? randomUUID(),
    channel: input.channel,
    recipient: input.recipient,
    message: input.message,
    attempt: 1,
    createdAt: new Date().toISOString(),
  };

  ch.publish(WORK_EXCHANGE, event.channel, Buffer.from(JSON.stringify(event)), {
    contentType: "application/json",
    persistent: true,
    messageId: event.id,
  });

  return event;
}

// Parks a failed event on its channel's retry queue with a per-message TTL. When
// the TTL expires the broker dead-letters it back onto the work queue, so the
// delay happens entirely inside RabbitMQ rather than by holding the consumer.
export function scheduleRetry(
  ch: AmqpChannel,
  event: NotificationEvent,
  delayMs: number,
  error: string,
): NotificationEvent {
  const next: NotificationEvent = {
    ...event,
    attempt: event.attempt + 1,
    lastError: error,
  };

  ch.sendToQueue(retryQueue(event.channel), Buffer.from(JSON.stringify(next)), {
    contentType: "application/json",
    persistent: true,
    messageId: next.id,
    expiration: String(delayMs),
  });

  return next;
}

// Sends an event that has exhausted its retries to the dead-letter exchange,
// which routes it to the channel's DLQ. The failure reason and final attempt
// count travel with it so the DLQ inspector can show why it ended up there.
export function deadLetter(
  ch: AmqpChannel,
  event: NotificationEvent,
  error: string,
): NotificationEvent {
  const dead: NotificationEvent = { ...event, lastError: error };

  ch.publish(DLX_EXCHANGE, dead.channel, Buffer.from(JSON.stringify(dead)), {
    contentType: "application/json",
    persistent: true,
    messageId: dead.id,
    headers: {
      "x-failure-reason": error,
      "x-attempts": dead.attempt,
    },
  });

  return dead;
}
