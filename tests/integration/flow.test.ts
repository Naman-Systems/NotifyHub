import { randomUUID } from "node:crypto";

import type { ConsumeMessage } from "amqplib";
import { afterAll, describe, expect, it } from "vitest";

import { connect, type Broker } from "../../src/broker/connection.js";
import { deadLetter, publishNotification } from "../../src/broker/publisher.js";
import { dlqQueue, retryQueue, workQueue } from "../../src/broker/topology.js";
import { readDlq } from "../../src/dlq/dlqInspector.js";
import type { NotificationEvent } from "../../src/types.js";

// These talk to a real RabbitMQ (docker compose up). Connect once up front so
// the suite can decide to skip cleanly when no broker is reachable, keeping
// `npm test` green without one.
let broker: Broker | undefined;
try {
  broker = await connect(1, 200);
} catch {
  broker = undefined;
}

// Pulls the next message off a queue, waiting up to `timeoutMs`.
function nextMessage(queue: string, timeoutMs: number): Promise<ConsumeMessage> {
  const ch = broker!.channel;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no message on ${queue} within ${timeoutMs}ms`)), timeoutMs);
    ch.consume(
      queue,
      (msg) => {
        if (!msg) return;
        clearTimeout(timer);
        ch.ack(msg);
        resolve(msg);
      },
      { noAck: false },
    ).then(({ consumerTag }) => {
      // Stop consuming once resolved/rejected so tests don't steal each other's messages.
      setTimeout(() => ch.cancel(consumerTag).catch(() => {}), timeoutMs + 50);
    });
  });
}

const suite = broker ? describe : describe.skip;

suite("notification broker flow", () => {
  afterAll(async () => {
    await broker?.close();
  });

  it("delivers a published event to its channel work queue", async () => {
    const id = randomUUID();
    publishNotification(broker!.channel, {
      id,
      channel: "email",
      recipient: "roundtrip@example.com",
      message: "hello",
    });

    const msg = await nextMessage(workQueue("email"), 2000);
    const event = JSON.parse(msg.content.toString()) as NotificationEvent;
    expect(event.id).toBe(id);
    expect(event.attempt).toBe(1);
  });

  it("dead-letters an event straight into the channel DLQ", async () => {
    const id = randomUUID();
    const event: NotificationEvent = {
      id,
      channel: "sms",
      recipient: "dead@example.com",
      message: "boom",
      attempt: 3,
      createdAt: new Date().toISOString(),
    };
    deadLetter(broker!.channel, event, "simulated failure");

    // give the broker a beat to route it
    await new Promise((r) => setTimeout(r, 200));
    const entries = await readDlq(["sms"]);
    const found = entries.find((e) => e.id === id);
    expect(found?.failureReason).toBe("simulated failure");

    await broker!.channel.purgeQueue(dlqQueue("sms"));
  });

  it("returns a retried event to the work queue after its backoff delay", async () => {
    const id = randomUUID();
    const event: NotificationEvent = {
      id,
      channel: "push",
      recipient: "retry@example.com",
      message: "later",
      attempt: 2,
      createdAt: new Date().toISOString(),
      lastError: "first try failed",
    };

    broker!.channel.sendToQueue(retryQueue("push"), Buffer.from(JSON.stringify(event)), {
      contentType: "application/json",
      persistent: true,
      expiration: "300",
    });

    const msg = await nextMessage(workQueue("push"), 3000);
    const back = JSON.parse(msg.content.toString()) as NotificationEvent;
    expect(back.id).toBe(id);
    expect(back.attempt).toBe(2);
  });
});
