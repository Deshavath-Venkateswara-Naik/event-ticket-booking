import { z } from 'zod';
import { HttpError } from '../errors.js';

/**
 * For router.param(): an id that is not a UUID cannot exist, so it is a 404.
 * Without this, PostgreSQL would reject the value and cause a 500.
 */
export function uuidParam(label) {
  return (req, res, next, value) => {
    next(z.guid().safeParse(value).success ? undefined : new HttpError(404, `${label} not found`));
  };
}
