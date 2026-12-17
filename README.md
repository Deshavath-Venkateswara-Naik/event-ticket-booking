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
