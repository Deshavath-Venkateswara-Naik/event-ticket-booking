import { z } from 'zod';
import { pool } from '../db.js';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

// "?city=&from=" means the same as leaving those parameters out.
const optional = (schema) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const searchText = (name) =>
  z
    .string({ error: `${name} must be sent only once` })
    .max(200, `${name} must be at most 200 characters`)
    // PostgreSQL text cannot contain this character, and rejects it with an error.
    .transform((value) => value.replaceAll('\0', ' ').trim());

const positiveInt = (name, max) => {
  const error = `${name} must be a whole number from 1 to ${max}`;
  return z
    .string({ error })
    .regex(/^\d+$/, error)
    .transform(Number)
    .refine((value) => value >= 1 && value <= max, error);
};

/**
 * Accepts a full timestamp, or a plain date that stands for a whole UTC day:
 * "from" starts at the beginning of that day and "to" includes all of it.
 */
const date = (name, timeForPlainDate) => {
  const error = `${name} must be a date such as 2030-01-31, or a timestamp such as 2030-01-31T18:00:00Z`;
  return z
    .union([
      z.iso.date().transform((value) => new Date(`${value}T${timeForPlainDate}Z`)),
      z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
    ], { error })
    // PostgreSQL has no year 0.
    .refine((value) => value.getUTCFullYear() >= 1 && value.getUTCFullYear() <= 9999, error);
};

export const searchSchema = z
  .object({
    q: optional(searchText('q')),
    city: optional(searchText('city')),
    from: optional(date('from', '00:00:00.000')),
    to: optional(date('to', '23:59:59.999')),
    page: optional(positiveInt('page', 1_000_000)),
    limit: optional(positiveInt('limit', MAX_LIMIT)),
  })
  .refine(({ from, to }) => !from || !to || from <= to, 'from must not be after to');

/**
 * Builds the search SQL. Only the filters in use appear in it, which lets
 * PostgreSQL choose the matching index. User input goes only into `values`,
 * never into the SQL text.
 */
export function buildSearch({ q, city, from, to, page = 1, limit = DEFAULT_LIMIT }) {
  const values = [];
  const bind = (value) => `$${values.push(value)}`;
  const conditions = [];
  let orderBy = 'starts_at, id';

  if (q) {
    // websearch_to_tsquery accepts any text without raising a syntax error.
    const query = `websearch_to_tsquery('english', ${bind(q)})`;
    conditions.push(`search_vector @@ ${query}`);
    orderBy = `ts_rank(search_vector, ${query}) DESC, starts_at, id`;
  }
  if (city) conditions.push(`city = ${bind(city)}`);
  if (from) conditions.push(`starts_at >= ${bind(from)}`);
  if (to) conditions.push(`starts_at <= ${bind(to)}`);

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const count = { text: `SELECT count(*)::int AS total FROM events ${where}`, values: [...values] };
  const items = {
    // The id at the end of ORDER BY keeps pages stable when other values tie.
    text: `SELECT id, name, venue, city, starts_at AS "startsAt", status
           FROM events ${where}
           ORDER BY ${orderBy}
           LIMIT ${bind(limit)} OFFSET ${bind((page - 1) * limit)}`,
    values,
  };
  return { items, count, page, limit };
}

export async function searchEvents(filters) {
  const { items, count, page, limit } = buildSearch(filters);
  const [itemsResult, countResult] = await Promise.all([pool.query(items), pool.query(count)]);
  return { items: itemsResult.rows, page, limit, total: countResult.rows[0].total };
}
