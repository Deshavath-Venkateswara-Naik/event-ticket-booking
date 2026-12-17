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

Errors are always `{ "error": "message" }`. Protected routes need
`Authorization: Bearer <token>`.

| Method and path | Who | Body |
|---|---|---|
| POST /auth/register | Anyone | `email`, `password` (8+ characters), `role` (`organizer` or `customer`) |
| POST /auth/login | Anyone | `email`, `password` |
| POST /events | Organizer | `name`, `venue`, `city`, `startsAt`, `description`, `layout` |
| PUT /events/:id | Owning organizer | Any of `name`, `venue`, `city`, `startsAt`, `description` |
| POST /events/:id/cancel | Owning organizer | none |
| GET /events/:id | Anyone | none |

The auth routes return `{ token, user: { id, email, role } }`. After 5 failed logins for one
account within 15 minutes, login returns 429 until the window passes.

`layout` is a list of rows, such as `[{ "row": "A", "seats": 10, "price": 1500 }]`,
with prices in the smallest currency unit. It cannot be changed after the event is
created. Every event route returns the event with all of its `seats`.
