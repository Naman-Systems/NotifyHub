import { randomUUID } from "node:crypto";
import http from "node:http";

import type { Channel as AmqpChannel } from "amqplib";

import { connect } from "../broker/connection.js";
import { publishNotification } from "../broker/publisher.js";
import { config } from "../config.js";
import { readDlq } from "../dlq/dlqInspector.js";
import { createLogger } from "../logger.js";
import { validateNotifyRequest } from "./validate.js";

const log = createLogger("api");
const BODY_LIMIT_BYTES = 64 * 1024;

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body);
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > BODY_LIMIT_BYTES) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

// Fans a single notification request out to the broker: one event per requested
// channel, all sharing one notification id so the channels stay independent but
// can still be correlated (and deduped) downstream.
async function handleNotify(
  ch: AmqpChannel,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<void> {
  let parsed: unknown;
  try {
    parsed = JSON.parse((await readBody(req)) || "null");
  } catch {
    sendJson(res, 400, { error: "invalid JSON body" });
    return;
  }

  const result = validateNotifyRequest(parsed);
  if (!result.ok) {
    sendJson(res, 422, { error: "validation failed", details: result.errors });
    return;
  }

  const id = randomUUID();
  for (const channel of result.value.channels) {
    publishNotification(ch, {
      id,
      channel,
      recipient: result.value.recipient,
      message: result.value.message,
    });
  }

  log.info("accepted notification", { id, channels: result.value.channels });
  sendJson(res, 202, { id, channels: result.value.channels });
}

async function main(): Promise<void> {
  const broker = await connect();

  const server = http.createServer((req, res) => {
    const route = `${req.method} ${req.url}`;

    if (route === "POST /notify") {
      handleNotify(broker.channel, req, res).catch((err) => {
        log.error("notify failed", { error: (err as Error).message });
        sendJson(res, 500, { error: "internal error" });
      });
      return;
    }

    if (route === "GET /dlq") {
      readDlq()
        .then((entries) => sendJson(res, 200, { count: entries.length, entries }))
        .catch((err) => {
          log.error("dlq read failed", { error: (err as Error).message });
          sendJson(res, 500, { error: "internal error" });
        });
      return;
    }

    if (route === "GET /health") {
      sendJson(res, 200, { status: "ok" });
      return;
    }

    sendJson(res, 404, { error: "not found" });
  });

  server.listen(config.port, () => {
    log.info("listening", { port: config.port });
  });

  const shutdown = async () => {
    server.close();
    await broker.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
