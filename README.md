# NotifyHub

A small notification fan-out service. Send one request in, and it gets delivered
out across several channels - email, SMS, push - independently, over a RabbitMQ
broker. Deliveries that fail are retried with a backoff, and anything that still
won't go through after a few tries ends up in a dead-letter queue instead of
disappearing.

The channels are mocked, so nothing real is ever sent, but they behave like the
real thing would: a bit of latency, the occasional failure, and a log line
saying what would have gone out. The point of the project is the messaging
patterns - fan-out, retries with backoff, dead-lettering, idempotency - not the
sending itself.

## What it does

- `POST /notify` fans a request out to each requested channel.
- One consumer per channel, each its own process, so a slow or failing channel
  doesn't hold up the others.
- Exponential backoff retries (1s, 2s, 4s...), driven by the broker rather than
  by parking the consumer.
- A dead-letter queue per channel for messages that run out of attempts, with a
  CLI and an endpoint to inspect it.
- An idempotency check so a redelivered message isn't processed twice.

## Delivery guarantee

**At-least-once.** A message that enters the system is delivered at least once,
short of the broker itself losing data. The flip side is that duplicates are
possible: a consumer can crash after doing the work but before acknowledging,
and the broker will hand the message to someone else.

Because of that, **consumers are idempotent**. Each one keeps a record of the
`notification id + channel` pairs it has already handled and skips any it sees
again. So duplicates can happen, but they don't cause double delivery, and
messages are not silently dropped.

This is deliberately *not* exactly-once. Exactly-once across a broker and an
external provider is a hard problem with little payoff at this size, so it's out
of scope on purpose.

## How it fits together

### Fan-out

```
  POST /notify
  { recipient, message, channels: [email, sms, push] }
        │
        ▼
  ┌────────────┐   one event per channel, all sharing one notification id
  │ API server │
  └─────┬──────┘
        │ publish, routing key = channel name
        ▼
  ┌───────────────────────┐
  │  notify.work exchange  │   (direct)
  └───┬────────┬───────┬───┘
 email│     sms│    push│
      ▼        ▼        ▼
 work.email  work.sms  work.push
      ▼        ▼        ▼
   email     sms      push        three independent consumer processes
   consumer  consumer consumer
```

### Retry and dead-letter (per channel)

```
  work.<channel> ──► consumer attempts delivery
                          │
             success      │      failure
        ◄──── ack ────────┤
                          ▼
                 attempts left?
                    │        │
                   yes       no
                    │        └──► publish to notify.dlx ──► dlq.<channel>
                    ▼
      publish to retry.<channel> with a per-message TTL = backoff(attempt)
                    │
             (TTL expires in the broker)
                    ▼
      dead-letters back to notify.work ──► work.<channel>, attempt + 1
```

The retry delay lives entirely inside RabbitMQ. A failed message is parked on a
retry queue with a time-to-live; when that expires the broker dead-letters it
straight back onto the work queue for another go. The consumer never sits and
sleeps, so it stays free to handle other messages.

## Quick start

You need Docker and Node 20+. Full details are in [SETUP.md](SETUP.md).

```bash
docker compose up -d     # start RabbitMQ
npm install
npm run start:all        # API + all three consumers
```

Send one:

```bash
curl -X POST localhost:3000/notify \
  -H 'content-type: application/json' \
  -d '{"recipient":"you@example.com","message":"hello","channels":["email","sms","push"]}'
```

Each consumer logs the copy it picked up. To watch the retry and dead-letter path
in action, force a channel to fail and inspect the DLQ:

```bash
EMAIL_FAILURE_RATE=1 npm run consumer:email   # then POST an email notification
npm run dlq                                    # see what landed in the DLQ
```

The RabbitMQ management UI is at http://localhost:15672 (guest / guest).

## Endpoints

| Method | Path      | Purpose                                          |
|--------|-----------|--------------------------------------------------|
| POST   | `/notify` | Accept a notification and fan it out to channels |
| GET    | `/dlq`    | Dead-letter queue contents as JSON               |
| GET    | `/health` | Liveness check                                   |

## Layout

```
src/
  api/          POST /notify, GET /dlq, GET /health, request validation
  broker/       connection, topology (exchanges + queues), publisher
  channels/     the generic consumer, the mock provider, one entry per channel
  retry/        pure backoff + dead-letter-decision functions
  idempotency/  in-memory dedupe store
  dlq/          reads the dead-letter queues
  cli.ts        the DLQ inspector command
tests/
  *.test.ts     unit tests for the pure pieces
  integration/  end-to-end tests against a real broker
```

## Tests

```bash
npm test
```

Unit tests cover the parts that don't need a broker - backoff timing, the
dead-letter decision, request validation, the dedupe store. The integration
tests exercise the real publish → work queue → retry → dead-letter path against
RabbitMQ; they skip themselves if no broker is reachable, so `npm test` is green
either way (start the broker first to actually run them).

## Trade-offs worth knowing

- **The idempotency store is in memory.** It resets when a consumer restarts, so
  a duplicate arriving after a restart could be delivered again. For a demo
  that's fine; a real deployment would back it with Redis or a database.
- **Retry delays use per-message TTL.** Within one channel's retry queue a
  longer-TTL message at the head can hold up shorter-TTL messages behind it
  (RabbitMQ only expires from the head). At the volumes here it doesn't bite, and
  it keeps the topology simple.
- **No persistence beyond the broker.** There's no database on purpose - state
  lives in RabbitMQ and in memory. The focus is the messaging, not storage.

See [SETUP.md](SETUP.md) for the full setup guide, configuration reference, and
notes on taking this to production.
