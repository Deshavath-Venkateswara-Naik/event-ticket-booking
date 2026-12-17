# Event Ticket Booking

React + Redux Toolkit frontend, Node.js + Express API, PostgreSQL.

## Setup

Requires Node 22.12+ (`nvm use`) and Docker.

```bash
docker compose up -d --wait      # PostgreSQL on port 5433

cd backend
npm install
cp .env.example .env             # then replace the placeholder secrets
npm run migrate
npm run seed
npm run dev                      # http://localhost:4000

# in a second terminal
cd frontend
npm install
cp .env.example .env
npm run dev                      # http://localhost:5173
```

To use your own PostgreSQL instead of Docker, create two databases and set
`DATABASE_URL` and `TEST_DATABASE_URL` in `backend/.env`.

## Seeded logins

The password for every account is `Password123!`.

| Role | Email |
|---|---|
| organizer | organizer@example.com |
| customer | customer1@example.com |
| customer | customer2@example.com |

## Email

Confirmation emails go to a test inbox, never to a real mailbox. Create a free
account at [Ethereal](https://ethereal.email) or [Mailtrap](https://mailtrap.io) and
put its SMTP settings in `backend/.env`. Without them bookings still work, and their
emails are recorded as `failed`.

Amounts in emails are shown in Indian rupees, with prices stored in paise.

## Tests

With the database running and `backend/.env` in place:

```bash
cd backend && npm test
```

This migrates the test database (`TEST_DATABASE_URL`) and runs every test against
it. The tests wipe that database, so they refuse to run unless its name contains
`test`. They never connect to `DATABASE_URL`.

`npm run test:required` runs only the five tests that the assignment requires:

| Required test | File |
|---|---|
| 1. 20 simultaneous holds for one seat: one 201 and nineteen 409 | `tests/holds.test.js` |
| 2. An expired hold frees its seats and cannot be paid for | `tests/payments.test.js` |
| 3. The same webhook twice creates one booking | `tests/payments.test.js` |
| 4. A missing or invalid signature returns 400 and changes nothing | `tests/payments.test.js` |
| 5. At most 6 seats per event, across separate requests | `tests/holds.test.js` |

## API

Errors are always `{ "error": "message" }`. When seats are already taken, the 409
also has `unavailableSeatIds`. Protected routes need
`Authorization: Bearer <token>`.

| Method and path | Who | Body |
|---|---|---|
| POST /auth/register | Anyone | `email`, `password` (8+ characters), `role` (`organizer` or `customer`) |
| POST /auth/login | Anyone | `email`, `password` |
| POST /events | Organizer | `name`, `venue`, `city`, `startsAt`, `description`, `layout` |
| PUT /events/:id | Owning organizer | Any of `name`, `venue`, `city`, `startsAt`, `description` |
| POST /events/:id/cancel | Owning organizer | none |
| GET /events/:id | Anyone | none |
| GET /events | Anyone | Query: `q`, `city`, `from`, `to`, `page`, `limit` (all optional) |
| POST /events/:id/holds | Customer | `seatIds` |
| GET /holds/:id | Customer who owns the hold | none |
| DELETE /holds/:id | Customer who owns the hold | none |
| POST /payments | Customer who owns the hold | `holdId` |
| POST /mock-provider/payments/:paymentId/complete | Customer who owns the payment | none |
| POST /webhooks/payment | Mock provider, signed | `paymentId`, `holdId`, `status`, `amount` |
| GET /bookings/me | Customer | Query: `page`, `limit` (optional) |

The auth routes return `{ token, user: { id, email, role } }`. After 5 failed logins for one
account within 15 minutes, login returns 429 until the window passes.

`layout` is a list of rows, such as `[{ "row": "A", "seats": 10, "price": 1500 }]`,
with prices in the smallest currency unit. It cannot be changed after the event is
created. Every event route except search returns the event with all of its `seats`.

### Event search

Returns `{ items, page, limit, total }`.

- `q` searches name and description, best match first. Without it, events are
  ordered by `startsAt`.
- `city` is an exact, case-sensitive match.
- `from` and `to` filter on `startsAt`, inclusive. Each is a timestamp or a plain
  date, which covers that whole day in UTC.
- `page` starts at 1. `limit` is 20 by default and at most 100.

Each item also has `startingPrice`, the cheapest seat of the event, and `seatsLeft`.
Cancelled events are included; check `status`.

`npm run explain:search` prints the query plans. PostgreSQL reads a table of a few
rows directly, because that is cheaper than any index, so the script turns
sequential scans off to show that each query can use its index.

### Seat holds

A hold is `{ holdId, eventId, seatIds, total, status, expiresAt }`. It is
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

Each message is `{ eventId, seatIds }`.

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

A booking is created only by a webhook with a valid signature. The signature is
checked on the raw bytes before anything is parsed or read from the database.

The webhook runs in one transaction that first locks the payment row. Deliveries of
the same webhook therefore take turns. The first one settles the payment, and the
others see that it is no longer `pending`, change nothing and return 200. As a
second barrier, `bookings.payment_id` and `bookings.hold_id` are unique.

If the hold has expired or been released, its seats are gone or the event is
cancelled, no seat is sold. The payment becomes `refund_required`, the reason is
stored in `refund_reason`, and the webhook returns 200. A wrong amount is treated the
same way, except that the webhook returns 400.

### Confirmation email

The email is sent after the booking has been committed, and the webhook does not
wait for it. A mail server that is slow or down therefore cannot affect a paid
booking.

Before sending, one `UPDATE` moves `email_status` from `pending` to `sending`. Only
one process can make that change, so an email is not sent twice. The result is
stored as `sent`, or as `failed` with the error, the number of attempts and the time
of the last one.

`npm run emails:retry` sends the failed emails again, along with any that were
interrupted by a crash. If a crash happens after the mail server accepted an email
but before that was recorded, the retry sends it a second time.

### Live updates

Seat changes are announced only after their transaction has committed, so a
rolled-back change is never sent. Messages say which seats changed, never who
changed them. They are a convenience for the UI: the database still decides whether
a seat can be held.

Announcements stay inside one API process. Running several instances would need a
shared Socket.IO adapter, such as the Redis one.
