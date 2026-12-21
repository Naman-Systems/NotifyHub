# Setup

Everything you need to get NotifyHub running locally and to understand how it's
wired. If you just want the two-minute version, see the Quick start in the
[README](README.md).

## Prerequisites

- **Node.js 20 or newer** (`node -v`)
- **Docker** with Compose v2 (`docker compose version`) - used for the broker

That's it. There's no database and no cloud account to set up.

## 1. Get the code and dependencies

```bash
git clone git@github.com:NamanBharsakale/NotifyHub.git
cd NotifyHub
npm install
```

## 2. Configure (optional)

The defaults work out of the box. To change anything, copy the example file and
edit it:

```bash
cp .env.example .env
```

| Variable                   | Default                              | Meaning                                   |
|----------------------------|--------------------------------------|-------------------------------------------|
| `AMQP_URL`                 | `amqp://guest:guest@localhost:5673`  | Broker connection string                  |
| `PORT`                     | `3000`                               | API port                                  |
| `MAX_ATTEMPTS`             | `3`                                  | Delivery tries before a message is dead-lettered |
| `EMAIL_FAILURE_RATE`       | `0.2`                                | Chance an email mock delivery fails (0..1) |
| `EMAIL_MIN_LATENCY_MS`     | `50`                                 | Lower bound on simulated email latency    |
| `EMAIL_MAX_LATENCY_MS`     | `300`                                | Upper bound on simulated email latency    |
| `SMS_*` / `PUSH_*`         | same as email                        | Same three knobs for the sms and push channels |

## 3. Start the broker

```bash
docker compose up -d
```

Wait a few seconds for it to report healthy:

```bash
docker compose ps
```

The management UI is at http://localhost:15673 (log in with `guest` / `guest`)
if you want to watch queues fill and drain.

## 4. Run the services

All four processes (API + one consumer per channel) in one terminal:

```bash
npm run start:all
```

Or run them separately, each in its own terminal, which makes the per-channel
logs easier to read:

```bash
npm run api
npm run consumer:email
npm run consumer:sms
npm run consumer:push
```

## 5. Send a notification

```bash
curl -X POST localhost:3000/notify \
  -H 'content-type: application/json' \
  -d '{"recipient":"you@example.com","message":"hello","channels":["email","sms","push"]}'
```

Response:

```json
{ "id": "…", "channels": ["email", "sms", "push"] }
```

Each consumer logs the copy it picked up. With the default 20% failure rate,
some attempts will fail and retry.

## 6. Watch a message reach the dead-letter queue

Force one channel to always fail and post a notification through it:

```bash
EMAIL_FAILURE_RATE=1 npm run consumer:email
```

After three attempts (1s, then 2s apart) the message lands in the DLQ. Inspect
it:

```bash
npm run dlq          # every channel
npm run dlq email    # one channel
```

Reading the DLQ leaves the messages in place, so it's safe to run repeatedly.

## Endpoints

| Method | Path      | Purpose                                            |
|--------|-----------|----------------------------------------------------|
| POST   | `/notify` | Accept a notification and fan it out to channels   |
| GET    | `/dlq`    | Dead-letter queue contents as JSON                 |
| GET    | `/health` | Liveness check                                     |

## Tests

```bash
npm test            # unit + integration
npm run test:watch  # watch mode
npm run typecheck   # tsc, no emit
```

The unit tests need nothing running. The integration tests talk to a real
RabbitMQ; if the broker is up they run, otherwise they skip themselves, so
`npm test` is green either way. Start the broker (step 3) to actually exercise
them.

## Shutting down

```bash
# stop the Node processes with Ctrl-C, then:
docker compose down        # stop the broker
docker compose down -v      # stop it and drop its data
```

## Troubleshooting

- **`ECONNREFUSED` on startup** - the broker isn't up yet. The services retry
  the connection for a while, so a fresh `docker compose up -d` followed by
  `npm run start:all` usually sorts itself out; if not, check `docker compose ps`.
- **Port 3000 already in use** - set `PORT` to something else, or stop whatever
  is holding it.
- **A message seems stuck** - open the management UI and look at the queue depths
  under `notify.work.*`, `notify.retry.*`, and `notify.dlq.*` to see where it is.

## Notes for a real deployment

This is a portfolio project, so a few things are intentionally kept simple. If
you were taking it further:

- The idempotency store is in memory and resets on restart - back it with Redis
  or a database so dedupe survives a restart.
- There's no auth on the API - put it behind a gateway or add a token check.
- The broker credentials are the default `guest` / `guest` - change them and
  supply `AMQP_URL` from a secret, not from a committed file.
- Run more than one instance of each consumer for throughput; the design already
  supports it, since state isn't shared between consumer processes.
