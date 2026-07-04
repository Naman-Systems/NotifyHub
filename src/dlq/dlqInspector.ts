import { connect } from "../broker/connection.js";
import { dlqQueue } from "../broker/topology.js";
import { CHANNELS, type Channel } from "../config.js";
import type { NotificationEvent } from "../types.js";

export interface DlqEntry {
  id: string;
  channel: Channel;
  recipient: string;
  message: string;
  retryCount: number;
  failureReason: string;
}

// Reads the contents of the dead-letter queues without removing anything. Each
// message is fetched, recorded, then requeued so repeated inspection is safe.
export async function readDlq(channels: readonly Channel[] = CHANNELS): Promise<DlqEntry[]> {
  const broker = await connect();
  const ch = broker.channel;
  const entries: DlqEntry[] = [];

  try {
    for (const channel of channels) {
      const queue = dlqQueue(channel);
      const held = [];

      for (;;) {
        const msg = await ch.get(queue, { noAck: false });
        if (!msg) break;
        held.push(msg);

        const event = JSON.parse(msg.content.toString()) as NotificationEvent;
        entries.push({
          id: event.id,
          channel,
          recipient: event.recipient,
          message: event.message,
          retryCount: event.attempt,
          failureReason: event.lastError ?? "unknown",
        });
      }

      for (const msg of held) ch.nack(msg, false, true);
    }
  } finally {
    await broker.close();
  }

  return entries;
}
