import { z } from 'zod';

// Same upper bound as the CHECK constraint on seats.price.
const MAX_PRICE = 100_000_000;

const text = (label, max) =>
  z
    .string({ error: `${label} is required and must be text` })
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    // PostgreSQL text cannot store this character.
    .refine((value) => !value.includes('\0'), `${label} contains an invalid character`);

const requiredText = (label, max) => text(label, max).min(1, `${label} is required`);

const details = {
  name: requiredText('name', 200),
  venue: requiredText('venue', 200),
  city: requiredText('city', 100),
  startsAt: z.iso
    .datetime({
      offset: true,
      error: 'startsAt is required and must be an ISO 8601 date and time, such as 2030-01-31T18:00:00Z',
    })
    .refine((value) => new Date(value) > new Date(), 'startsAt must be in the future'),
  // Must be sent, but may be empty.
  description: text('description', 5000),
};

const layoutRow = z.object(
  {
    row: z
      .string({ error: 'Each layout row needs a row label' })
      .regex(/^[A-Z]{1,3}$/, 'Row labels must be 1 to 3 capital letters, such as A'),
    seats: z
      .int({ error: 'seats must be a whole number' })
      .min(1, 'seats must be at least 1')
      .max(100, 'seats must be at most 100 per row'),
    price: z
      .int({ error: 'price must be a whole number in the smallest currency unit' })
      .min(0, 'price cannot be negative')
      .max(MAX_PRICE, `price must be at most ${MAX_PRICE}`),
  },
  { error: 'Each layout row must be an object with row, seats and price' },
);

const layout = z
  .array(layoutRow, { error: 'layout is required and must be a list of rows' })
  .min(1, 'layout must have at least one row')
  .max(100, 'layout must have at most 100 rows')
  .refine(
    (rows) => new Set(rows.map((r) => r?.row)).size === rows.length,
    'Row labels must be unique',
  );

const notAnObject = { error: 'Request body must be a JSON object' };

export const createEventSchema = z.object({ ...details, layout }, notAnObject);

export const updateEventSchema = z
  .object(
    {
      ...details,
      // Rejected rather than ignored, so nobody believes the seats have changed.
      layout: z.undefined({ error: 'layout cannot be changed after the event is created' }),
    },
    notAnObject,
  )
  .partial()
  .refine(
    (body) => Object.values(body).some((value) => value !== undefined),
    'Send at least one of name, venue, city, startsAt or description',
  );
