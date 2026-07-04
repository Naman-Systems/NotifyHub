# NotifyHub

A small notification fan-out service. You send one request in, and it gets
delivered out across several channels (email, SMS, push) independently, over a
RabbitMQ broker. Deliveries that fail are retried with a backoff, and anything
that still won't go through after a few tries ends up in a dead-letter queue
instead of vanishing.

The channels are mocked - nothing real is ever sent - but they behave like the
real thing would: some latency, an occasional failure, and a log line saying
what would have gone out.

## What's in the box

- A `POST /notify` endpoint that fans a request out to each requested channel.
- One consumer per channel, each its own process, so a slow or failing channel
  doesn't hold up the others.
- Exponential backoff retries (1s, 2s, 4s...) handled by the broker, not by
  parking the consumer.
- A dead-letter queue per channel for messages that run out of attempts, plus a
  CLI to look at what's in there.
- An idempotency check so a redelivered message isn't processed twice.

## Delivery guarantee

**At-least-once.** A message that enters the system is delivered at least once,
short of the broker itself losing data. The flip side is that duplicates are
possible: a consumer can crash after doing the work but before acknowledging,
and the broker will hand the message to someone else.

Because of that, **consumers must be idempotent**. Each one keeps a record of
the `notification id + channel` pairs it has already delivered and skips any it
sees again. So: duplicates can happen, but they don't cause double delivery, and
messages are not silently dropped.

This is deliberately *not* exactly-once. Exactly-once across a broker and an
external provider is a hard problem with little payoff for a project this size,
so it's out of scope on purpose.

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
  ┌──────────────────────┐
  │  notify.work exchange │   (direct)
  └───┬────────┬───────┬──┘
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

## Running it

You need Docker and Node 20+.

```bash
# 1. start the broker
docker compose up -d

# 2. install deps
npm install

# 3. start the API and all three consumers together
npm run start:all
```

Then, in another terminal, send a notification:

```bash
curl -X POST localhost:3000/notify \
  -H 'content-type: application/json' \
  -d '{"recipient":"you@example.com","message":"hello","channels":["email","sms","push"]}'
```

You'll see each consumer pick up its copy and log what it would have sent. Some
will fail and retry - that's the default 20% failure rate doing its job.

The RabbitMQ management UI is at http://localhost:15672 (guest / guest) if you
want to watch the queues.

### Seeing the retry and DLQ behaviour

Force a channel to always fail and watch a message climb the backoff and land in
the DLQ:

```bash
EMAIL_FAILURE_RATE=1 npm run consumer:email
# then POST a notification with "email" in its channels
```

After three attempts (1s, then 2s apart) the message gives up and goes to the
dead-letter queue. Look at it with:

```bash
npm run dlq            # all channels
npm run dlq email      # just one channel
```

Reading the DLQ doesn't remove anything, so you can run it as often as you like.

You can also hit `GET /dlq` for the same information as JSON, and `GET /health`
for a liveness check.

## Configuration

Everything has a sensible default; copy `.env.example` to `.env` to override.

| Variable                 | Default                                 | What it does                          |
|--------------------------|-----------------------------------------|---------------------------------------|
| `AMQP_URL`               | `amqp://guest:guest@localhost:5672`     | Broker connection string              |
| `PORT`                   | `3000`                                   | API port                              |
| `MAX_ATTEMPTS`           | `3`                                      | Tries before a message is dead-lettered |
| `<CHANNEL>_FAILURE_RATE` | `0.2`                                    | Chance a mock delivery fails (0..1)   |
| `<CHANNEL>_MIN_LATENCY_MS` | `50`                                   | Lower bound on simulated latency      |
| `<CHANNEL>_MAX_LATENCY_MS` | `300`                                  | Upper bound on simulated latency      |

`<CHANNEL>` is one of `EMAIL`, `SMS`, `PUSH`.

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
  *.test.ts             unit tests for the pure pieces
  integration/          end-to-end tests against a real broker
```

## Tests

```bash
npm test
```

The unit tests cover the parts that don't need a broker - backoff timing, the
dead-letter decision, request validation, the dedupe store. The integration
tests exercise the real publish → work queue → retry → dead-letter path against
RabbitMQ; they skip themselves automatically if no broker is reachable, so
`npm test` is green either way (start the broker first to actually run them).

## Trade-offs worth knowing

- **The idempotency store is in memory.** It resets when a consumer restarts, so
  a duplicate that arrives after a restart could be delivered again. For a demo
  that's fine; a real deployment would back it with Redis or a database.
- **Retry delays use per-message TTL.** Within one channel's retry queue a
  longer-TTL message at the head can hold up shorter-TTL messages behind it
  (RabbitMQ only expires from the head). At the volumes here it doesn't bite, and
  it keeps the topology simple.
- **No persistence beyond the broker.** There's no database. Delivery history and
  state live in RabbitMQ and in memory, on purpose - the point of the project is
  the messaging patterns, not storage.
