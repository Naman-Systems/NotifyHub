import { randomUUID } from "node:crypto";

import type { Channel as AmqpChannel } from "amqplib";

import type { Channel } from "../config.js";
import type { NotificationEvent } from "../types.js";
import { WORK_EXCHANGE } from "./topology.js";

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
