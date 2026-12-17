# Event Ticket Booking

Customers pick seats on a live seat map, hold them for 10 minutes, pay through a mock
provider and get a confirmation email. Organizers create the events. Many customers
may try to book the same seat at the same moment, and only one of them gets it.

- **Backend** (`backend/`): Node.js, Express, PostgreSQL with plain SQL (`pg`), Socket.IO
- **Frontend** (`frontend/`): React, Redux Toolkit, Vite

Contents: [Setup](#setup) · [Seeded logins](#seeded-logins-development-only) ·
[Tests](#tests) · [API](#api) · [Socket.IO](#live-seat-updates) ·
[Design decisions](#design-decisions) · [Limitations](#known-limitations)

## Setup

You need Node 22.12 or newer (`nvm install` picks the right one) and Docker.

### 1. Database

```bash
docker compose up -d --wait
```

This starts PostgreSQL 16 on port 5433 with two databases: `ticketing` for the app and
`ticketing_test` for the tests. To use your own PostgreSQL instead, create two
databases and set `DATABASE_URL` and `TEST_DATABASE_URL` in `backend/.env`. The name of
the test database must contain `test`.

### 2. Backend

```bash
cd backend
npm install
cp .env.example .env
npm run migrate
npm run seed
npm run dev
```

The API runs on http://localhost:4000. `GET /health` answers `{ "status": "ok" }`.

The placeholder secrets in `.env` are enough to try the app on your own machine.
Anywhere else, replace `JWT_SECRET` and `WEBHOOK_SECRET` with random values.

### 3. Frontend

In a second terminal:

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open http://localhost:5173. To see live updates, log in as a different customer in a
normal and a private window, and open the same event in both.

### 4. Email (optional)

Confirmation emails go to a test inbox, never to a real mailbox. Create a free account
at [Ethereal](https://ethereal.email) or [Mailtrap](https://mailtrap.io), put its SMTP
settings in `backend/.env` and restart the backend. Without them, bookings still work
and their emails are recorded as `failed`. `npm run emails:retry` sends those later.

### Configuration

Every variable is listed in [backend/.env.example](backend/.env.example) and
[frontend/.env.example](frontend/.env.example). The ones worth changing while trying
things out:

| Variable | Default | Meaning |
|---|---|---|
| `HOLD_DURATION_SECONDS` | 600 | How long seats stay held. Try 30 to watch a hold expire. |
| `EXPIRY_JOB_INTERVAL_SECONDS` | 10 | How often expired holds are released, 30 at most |

### Backend commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the API and restarts it on changes |
| `npm run migrate` / `npm run migrate:down` | Applies the migrations / undoes the last one |
| `npm run seed` | Adds the demo users and events, once |
| `npm test` | Runs all tests |
| `npm run emails:retry` | Sends unsent confirmation emails again |
| `npm run explain:search` | Prints the query plans of the event search |

## Seeded logins (development only)

These accounts exist only in a seeded development database. Never seed a public
deployment with them. The password for each is `Password123!`.

| Role | Email |
|---|---|
| organizer | organizer@example.com |
| customer | customer1@example.com |
| customer | customer2@example.com |

## Tests

With the database running and `backend/.env` in place, one command in `backend/` runs
everything:

```bash
npm test
```

The tests use Jest and Supertest against a real PostgreSQL database, set by
`TEST_DATABASE_URL`. The command applies the migrations to it first. The tests wipe
that database, so they refuse to run unless its name contains `test`. They never
connect to `DATABASE_URL`.

`npm run test:required` runs only the five tests that the assignment requires:

| Required test | File |
|---|---|
| 1. 20 simultaneous holds for one seat: one 201 and nineteen 409 | `tests/holds.test.js` |
| 2. An expired hold frees its seats and cannot be paid for | `tests/payments.test.js` |
| 3. The same webhook twice creates one booking | `tests/payments.test.js` |
| 4. A missing or invalid signature returns 400 and changes nothing | `tests/payments.test.js` |
| 5. At most 6 seats per event, across separate requests | `tests/holds.test.js` |

## API

Protected routes need the header `Authorization: Bearer <token>`.

| Method and path | Who can call it | Success | Errors |
|---|---|---|---|
| `POST /auth/register` | Anyone | 201 | 400, 409 |
| `POST /auth/login` | Anyone | 200 | 400, 401, 429 |
| `POST /events` | Organizer | 201 | 400, 401, 403 |
| `PUT /events/:id` | Owning organizer | 200 | 400, 401, 403, 404, 409 |
| `POST /events/:id/cancel` | Owning organizer | 200 | 401, 403, 404 |
| `GET /events/:id` | Anyone | 200 | 404 |
| `GET /events` | Anyone | 200 | 400 |
| `POST /events/:id/holds` | Customer | 201 | 400, 401, 403, 404, 409 |
| `GET /holds/:id` | Customer who owns the hold | 200 | 401, 403, 404 |
| `DELETE /holds/:id` | Customer who owns the hold | 200 | 401, 403, 404, 409 |
| `POST /payments` | Customer who owns the hold | 201 (200 if repeated) | 400, 401, 403, 404, 409 |
| `POST /mock-provider/payments/:paymentId/complete` | Customer who owns the payment | 200 | 401, 403, 404 |
| `POST /webhooks/payment` | Mock provider, signed | 200 | 400, 404 |
| `GET /bookings/me` | Customer | 200 | 400, 401, 403 |

### Errors

Every error has the same format, with a message that a person can read:

```json
{ "error": "This hold has expired" }
```

When seats are already taken, the 409 also has `unavailableSeatIds`.

| Status | Meaning |
|---|---|
| 400 | Invalid input, or a missing or invalid webhook signature |
| 401 | Missing, invalid or expired token, or a wrong email or password |
| 403 | Logged in, but with the wrong role or not the owner |
| 404 | Unknown id or route |
| 409 | Conflict with the current state: seat taken, over 6 seats, hold expired, event cancelled, email already registered |
| 429 | Too many failed logins |

An unexpected failure returns 500 in the same format, without internal details.

### Conventions

- Prices, totals and amounts are integers in the smallest currency unit. The frontend
  and the emails show them as Indian rupees, so `250000` is ₹2,500.
- Timestamps are ISO 8601 in UTC, and ids are UUIDs.
- Lists return `{ items, page, limit, total }`. `page` starts at 1. `limit` is 20 by
  default and at most 100.

### Authentication

`POST /auth/register` takes `email`, `password` (at least 8 characters) and `role`
(`organizer` or `customer`). `POST /auth/login` takes `email` and `password`. Both
return `{ token, user: { id, email, role } }`.

After 5 failed logins for one account within 15 minutes, login returns 429 until the
window passes, even for the right password.

### Events

`POST /events` takes all of these fields. `description` may be empty.

```json
{
  "name": "Jazz Night",
  "venue": "Town Hall",
  "city": "Hyderabad",
  "startsAt": "2030-01-31T18:00:00Z",
  "description": "Live jazz.",
  "layout": [{ "row": "A", "seats": 10, "price": 150000 }]
}
```

`PUT /events/:id` takes any of them except `layout`, which cannot change once seats can
be booked. A cancelled event cannot be edited. These routes and `GET /events/:id`
return the event with `status` and all of its `seats`, each with `id`, `row`, `number`,
`price` and `state`.

### Event search

`GET /events` takes these query parameters, all optional, along with `page` and `limit`:

- `q` searches name and description, best match first. Without it, events are
  ordered by `startsAt`.
- `city` is an exact, case-sensitive match.
- `from` and `to` filter on `startsAt`, inclusive. Each is a timestamp or a plain
  date, which covers that whole day in UTC.

Each item also has `startingPrice`, the cheapest seat of the event, and `seatsLeft`.
Cancelled events are included; check `status`.

### Seat holds

`POST /events/:id/holds` takes `{ "seatIds": [...] }`. A hold is `{ holdId, eventId, seatIds, total, status, expiresAt }`. It is
all-or-nothing, and a customer can hold at most 6 seats per event.

### Payments

1. `POST /payments` returns a `pending` payment for the hold's total. Repeating the
   request returns the same pending payment.
2. `POST /mock-provider/payments/:paymentId/complete` plays the customer paying. It
   sends a signed webhook to this API and returns the resulting payment.
3. The webhook sets `status` to `succeeded` and creates the booking, or sets it to
   `refund_required` with a `refundReason`.

The webhook's `X-Signature` header is the hex HMAC-SHA256 of the raw request body,
using `WEBHOOK_SECRET`.

### Bookings

`GET /bookings/me` lists the caller's bookings, newest first. Each has `reference`,
`total`, `createdAt`, `holdId`, its `event` and its `seats`.

### Live seat updates

Socket.IO runs on the same port as the API. Connect with
`io(url, { auth: { token } })`. Without a valid JWT the connection is refused.

| Client sends | Acknowledgement |
|---|---|
| `event:join` with `{ eventId }` | `{ ok: true }` or `{ error: "message" }` |
| `event:leave` with `{ eventId }` | `{ ok: true }` or `{ error: "message" }` |

| Server sends to the event's room | When |
|---|---|
| `seat:held` | Seats were held |
| `seat:released` | A hold was released or expired |
| `seat:sold` | A payment was confirmed |

Each message is `{ eventId, seatIds, state }`, where `state` is the new state of those
seats: `held`, `available` or `sold`. It always matches the name of the message.

Messages sent while a client is disconnected are not stored or repeated. On every
connect and reconnect, the client must send `event:join` again and then reload the
seats with `GET /events/:id`. Joining first means that no change can slip in between
the two steps.

## Design decisions

### Preventing double booking

PostgreSQL decides who gets a seat, not application memory. Creating a hold is one
transaction that:

1. locks the event row (`FOR SHARE`), so the event cannot be cancelled midway;
2. takes an advisory lock for this customer and event, so parallel requests cannot
   both pass the 6-seat check;
3. locks the requested seats with `SELECT ... ORDER BY id FOR UPDATE`;
4. stops with a 409 if any seat is not `available`;
5. inserts the hold and marks its seats `held`.

When many requests want the same seat, the first one gets the lock. The others wait,
then see that the seat is held and get a 409. Seats are always locked in the same
order, so overlapping requests queue up instead of deadlocking.

The schema backs this up: a seat has a single `hold_id`, and a CHECK constraint
requires it to be set exactly when the seat is held or sold.

### Expiring holds

A job in the API process runs every `EXPIRY_JOB_INTERVAL_SECONDS` (10 by default,
30 at most). It finds active holds whose `expires_at` has passed. For each one, a
single transaction marks the hold `expired` and returns its `held` seats to
`available`. Sold seats are never touched.

It locks each hold with `FOR UPDATE SKIP LOCKED`, so several API instances can run
the job at the same time without doing the work twice or waiting for each other. One
hold that fails is logged and retried on the next run, and does not stop the rest.

An expired hold can never be paid for, even if the job has not run yet: creating a
payment and processing the webhook both compare `expires_at` with the clock.

### Payments and duplicate webhooks

A booking is created only by a webhook with a valid signature, never because the
browser says that the payment is done.

**Signature.** The webhook route reads the raw bytes of the body (`express.raw`,
registered before the JSON parser) and computes their HMAC-SHA256. Parsing the JSON and
writing it out again could change spaces or the order of fields, and with them the
signature. The comparison takes the same time wherever the first difference is
(`crypto.timingSafeEqual`), so response times do not help anyone guess a signature. All
of this happens before the body is parsed or the database is touched.

**Duplicates.** The webhook runs in one transaction that first locks the payment row. Deliveries of
the same webhook therefore take turns. The first one settles the payment, and the
others see that it is no longer `pending`, change nothing and return 200. As a
second barrier, `bookings.payment_id` and `bookings.hold_id` are unique.

**Refunds.** If the hold has expired or been released, its seats are gone or the event is
cancelled, no seat is sold. The payment becomes `refund_required`, the reason is
stored in `refund_reason`, and the webhook returns 200. A wrong amount is treated the
same way, except that the webhook returns 400.

### Confirmation email

The email is sent in the background, after the booking has been committed. The webhook
does not wait for it, for two reasons. A mail server that is slow or down must not
affect a booking that has been paid for. And a real provider that waits too long for
the webhook's answer would treat it as failed and send it again.

Before sending, one `UPDATE` moves `email_status` from `pending` to `sending`. Only one
process can make that change, so repeated or simultaneous webhooks send one email. The
result is stored as `sent`, or as `failed` with the error, the number of attempts and
the time of the last one.

### Event search

`q` uses a generated `tsvector` column, in which the name weighs more than the
description, with a GIN index. The query contains only the filters in use, so that
PostgreSQL can choose the matching index, and all input is passed as bound parameters.

`npm run explain:search` prints the plans. PostgreSQL reads a table of a few rows
directly, because that is cheaper than any index, so the script sets
`enable_seqscan = off` to show that each query can use its index. On the seeded data,
shortened:

```
q=jazz         Bitmap Index Scan on events_search_vector_idx
               Index Cond: (search_vector @@ 'jazz'::tsquery)
city=Hyderabad Bitmap Index Scan on events_city_idx
               Index Cond: (city = 'Hyderabad'::text)
from and to    Bitmap Index Scan on events_starts_at_idx
               Index Cond: ((starts_at >= ...) AND (starts_at <= ...))
```

With about 50,000 events and default settings, all three use an index.

### Live updates

Seat changes are announced only after their transaction has committed, so a
rolled-back change is never sent. Messages say which seats changed, never who
changed them. They are a convenience for the UI: the database still decides whether
a seat can be held.

### Frontend

Event, seats, hold and payment each have a Redux Toolkit slice. After paying, the page
shows a waiting state and polls `GET /bookings/me`. It shows the confirmation only when
the server reports the booking. If the connection drops during the payment, the page
asks the server about the hold instead of offering to pay twice.

## Known limitations

- **One API process for live updates.** Seat changes are announced inside the process
  that made them. Several instances would need a shared Socket.IO adapter, such as the
  Redis one. Holds, expiry and payments already work with several instances.
- **No automatic email retry.** Failed emails are recorded, but someone has to run
  `npm run emails:retry`. If the process crashes after the mail server accepted an email
  and before that was saved, the retry sends it a second time.
- **Refunds are only marked.** `refund_required` and its reason are stored, but nothing
  processes them. Cancelling an event does not refund its existing bookings either.
- **The token is in `localStorage`**, where a malicious script on the page could read it.
  It also stays valid until it expires, as there is no way to revoke it.
- **Past events** are still listed and can still be booked.
- **City search is exact**, including capitals.
- **No automated frontend tests.**

## What I would improve with more time

1. Browser tests for the booking flow, run with the API tests on every push.
2. A worker that retries emails with growing delays, and one that processes refunds.
3. Organizer pages to edit and cancel events. The API already supports both.
4. A list of cities to choose from in the search, and no bookings after an event starts.
5. Short-lived tokens with a refresh token in an httpOnly cookie.
6. The Redis adapter for Socket.IO, to run more than one API instance.
