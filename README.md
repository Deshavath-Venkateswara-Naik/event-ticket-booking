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

## Tests

With the database running and `backend/.env` in place:

```bash
cd backend && npm test
```

This migrates the test database (`TEST_DATABASE_URL`) and runs every test against
it. The tests wipe that database.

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

Cancelled events are included; check `status`.

`npm run explain:search` prints the query plans. PostgreSQL reads a table of a few
rows directly, because that is cheaper than any index, so the script turns
sequential scans off to show that each query can use its index.

### Seat holds

A hold is `{ holdId, eventId, seatIds, total, status, expiresAt }`. It is
all-or-nothing, and a customer can hold at most 6 seats per event.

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
