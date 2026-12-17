-- Up Migration

CREATE TYPE user_role      AS ENUM ('organizer', 'customer');
CREATE TYPE event_status   AS ENUM ('active', 'cancelled');
CREATE TYPE seat_state     AS ENUM ('available', 'held', 'sold');
CREATE TYPE hold_status    AS ENUM ('active', 'released', 'expired', 'consumed');
CREATE TYPE payment_status AS ENUM ('pending', 'succeeded', 'refund_required');
CREATE TYPE email_status   AS ENUM ('pending', 'sending', 'sent', 'failed');

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  -- Stored in lower case so that uniqueness ignores case.
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  role          user_role NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- One row per failed login, used for the "5 failures in 15 minutes" limit.
-- Keyed by email so unknown accounts behave the same as real ones.
CREATE TABLE failed_logins (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email        text NOT NULL CHECK (email = lower(email)),
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX failed_logins_email_attempted_at_idx ON failed_logins (email, attempted_at);

CREATE TABLE events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id  uuid NOT NULL REFERENCES users (id),
  name          text NOT NULL,
  venue         text NOT NULL,
  city          text NOT NULL,
  description   text NOT NULL DEFAULT '',
  starts_at     timestamptz NOT NULL,
  status        event_status NOT NULL DEFAULT 'active',
  created_at    timestamptz NOT NULL DEFAULT now(),
  -- A match in the name ranks above a match in the description.
  search_vector tsvector NOT NULL GENERATED ALWAYS AS (
    setweight(to_tsvector('english', name), 'A') ||
    setweight(to_tsvector('english', description), 'B')
  ) STORED
);
CREATE INDEX events_search_vector_idx ON events USING gin (search_vector);
CREATE INDEX events_city_idx          ON events (city);
CREATE INDEX events_starts_at_idx     ON events (starts_at);
CREATE INDEX events_organizer_id_idx  ON events (organizer_id);

CREATE TABLE holds (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users (id),
  event_id   uuid NOT NULL REFERENCES events (id),
  status     hold_status NOT NULL DEFAULT 'active',
  total      integer NOT NULL CHECK (total >= 0),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX holds_active_expires_at_idx ON holds (expires_at) WHERE status = 'active';
CREATE INDEX holds_user_id_event_id_idx  ON holds (user_id, event_id);

CREATE TABLE seats (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  row      text NOT NULL CHECK (row ~ '^[A-Z]+$'),
  number   integer NOT NULL CHECK (number > 0),
  -- The upper bound keeps the total of a 6-seat hold inside an integer.
  price    integer NOT NULL CHECK (price BETWEEN 0 AND 100000000),
  state    seat_state NOT NULL DEFAULT 'available',
  -- The hold that currently owns this seat. It stays set once the seat is
  -- sold, so a booking finds its seats through its hold. A single column means
  -- a seat cannot belong to two holds.
  hold_id  uuid REFERENCES holds (id),
  UNIQUE (event_id, row, number),
  CONSTRAINT seats_hold_matches_state CHECK ((state = 'available') = (hold_id IS NULL))
);
CREATE INDEX seats_event_id_state_idx ON seats (event_id, state);
CREATE INDEX seats_hold_id_idx        ON seats (hold_id) WHERE hold_id IS NOT NULL;

CREATE TABLE payments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hold_id       uuid NOT NULL REFERENCES holds (id),
  user_id       uuid NOT NULL REFERENCES users (id),
  amount        integer NOT NULL CHECK (amount >= 0),
  status        payment_status NOT NULL DEFAULT 'pending',
  refund_reason text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payments_refund_has_reason
    CHECK ((status = 'refund_required') = (refund_reason IS NOT NULL))
);
CREATE INDEX payments_hold_id_idx ON payments (hold_id);
CREATE INDEX payments_user_id_idx ON payments (user_id);

CREATE TABLE bookings (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid NOT NULL REFERENCES users (id),
  event_id              uuid NOT NULL REFERENCES events (id),
  -- Both unique: a repeated webhook, or a second payment for the same hold,
  -- can never create a second booking.
  hold_id               uuid NOT NULL UNIQUE REFERENCES holds (id),
  payment_id            uuid NOT NULL UNIQUE REFERENCES payments (id),
  reference             text NOT NULL UNIQUE,
  total                 integer NOT NULL CHECK (total >= 0),
  email_status          email_status NOT NULL DEFAULT 'pending',
  email_error           text,
  email_attempts        integer NOT NULL DEFAULT 0 CHECK (email_attempts >= 0),
  email_last_attempt_at timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bookings_user_id_created_at_idx ON bookings (user_id, created_at DESC);
CREATE INDEX bookings_unsent_email_idx ON bookings (email_last_attempt_at) WHERE email_status <> 'sent';

-- Down Migration

DROP TABLE bookings, payments, seats, holds, events, failed_logins, users;
DROP TYPE email_status, payment_status, hold_status, seat_state, event_status, user_role;
