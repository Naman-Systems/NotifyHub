# NotifyHub

**One request in, many channels out, and a failing channel doesn’t take the others down.**

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20%2B-5FA04E?logo=nodedotjs&logoColor=white)
![RabbitMQ](https://img.shields.io/badge/RabbitMQ-FF6600?logo=rabbitmq&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)

NotifyHub is a small notification fan-out service built on RabbitMQ. A single `POST /notify` is split into one message per channel (email, SMS, push), each handled by its own consumer process.

The providers are **mocked**: nothing is actually sent, but each one adds latency, fails occasionally and logs what would have gone out. The project is about the messaging patterns, not the sending.

## Highlights

| Pattern | How it works here |
|---|---|
| **Fan-out** | A direct exchange routes each event to its channel’s work queue |
| **Failure isolation** | One consumer process per channel |
| **Exponential backoff** | 1s, 2s, 4s…, timed by broker TTLs, so consumers never sleep |
| **Dead-lettering** | One DLQ per channel, inspectable by CLI or HTTP |
| **Idempotency** | Handled `notification id + channel` pairs are skipped |

## Architecture

```mermaid
flowchart LR
    C([Client]) -->|POST /notify| A[API server]
    A -->|routing key = channel| X{{notify.work}}
    X --> QE[(work.email)] --> E[Email consumer]
    X --> QS[(work.sms)] --> S[SMS consumer]
    X --> QP[(work.push)] --> P[Push consumer]
```

All events from one request share a notification id.

### Retry and dead-letter path (per channel)

```mermaid
flowchart TD
    W[(work.channel)] --> D{Delivery succeeds?}
    D -->|yes| K([ack])
    D -->|no| L{Attempts left?}
    L -->|yes| R[(retry.channel<br/>TTL = backoff)]
    R -->|TTL expires, attempt + 1| X{{notify.work}}
    X --> W
    L -->|no| DX{{notify.dlx}}
    DX --> Q[(dlq.channel)]
```

A failed message is parked on a retry queue with a per-message TTL. When it expires, RabbitMQ dead-letters it back to the work exchange. The consumer stays free to process other messages in the meantime.

## Quick start

**Prerequisites:** Docker and Node.js 20+

```bash
docker compose up -d     # start RabbitMQ
npm install
npm run start:all        # API + all three consumers
```

Send a notification:

```bash
curl -X POST localhost:3000/notify \
  -H 'content-type: application/json' \
  -d '{"recipient":"you@example.com","message":"hello","channels":["email","sms","push"]}'
```

Each consumer logs the copy it picked up. The RabbitMQ management UI is at <http://localhost:15672> (`guest` / `guest`).

See [SETUP.md](SETUP.md) for configuration and production notes.

## See retries and dead-lettering in action

Stop `start:all` if it’s running, then restart it with email forced to fail:

```bash
EMAIL_FAILURE_RATE=1 npm run start:all
```

Send the request above again. SMS and push are unaffected, while email retries with growing delays and then lands in its DLQ. In a second terminal:

```bash
npm run dlq              # or: curl localhost:3000/dlq
```

## API

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/notify` | Fan a notification out to the requested channels |
| `GET` | `/dlq` | Dead-letter queue contents as JSON |
| `GET` | `/health` | Liveness check |

**`POST /notify` body**

| Field | Type | Description |
|---|---|---|
| `recipient` | string | Who the notification is for |
| `message` | string | The text to deliver |
| `channels` | array | Any of `email`, `sms`, `push` |

## Delivery guarantee

**At-least-once processing, not exactly-once.** A queued message is acknowledged only after it has been handled: delivered, scheduled for retry or dead-lettered. If a consumer dies before acknowledging, RabbitMQ redelivers it. This assumes the broker itself doesn’t lose data.

Redelivery means duplicates are possible. Each consumer records the `notification id + channel` pairs it has handled and skips repeats. Because that record is held in memory, it **does not survive a consumer restart**: a crash after sending but before acknowledging can send the same notification twice.

Exactly-once delivery across a broker and an external provider is deliberately out of scope.

## Design trade-offs

| Decision | Upside | Cost | Production alternative |
|---|---|---|---|
| In-memory dedupe store | No extra infrastructure | Forgotten on restart | Redis or a database |
| Per-message TTL on one retry queue per channel | Simple topology | RabbitMQ expires from the head, so a long delay can hold back shorter ones | One retry queue per delay tier |
| No database | Keeps the focus on messaging | State lives only in RabbitMQ and memory | Persist notification status |

## Project layout

```
src/
  api/          HTTP routes and request validation
  broker/       connection, topology (exchanges + queues), publisher
  channels/     generic consumer, mock provider, one entry per channel
  retry/        pure backoff and dead-letter decision functions
  idempotency/  in-memory dedupe store
  dlq/          dead-letter queue reader
  cli.ts        DLQ inspector command
tests/
  *.test.ts     unit tests
  integration/  end-to-end tests against a real broker
```

## Tests

```bash
docker compose up -d     # needed for the integration tests
npm test
```

- **Unit tests** cover backoff timing, the dead-letter decision, request validation and the dedupe store. No broker needed.
- **Integration tests** exercise publish → work queue → retry → dead-letter against RabbitMQ.

> **Note:** integration tests are skipped when no broker is reachable, so a passing run without RabbitMQ covers the unit tests only.
