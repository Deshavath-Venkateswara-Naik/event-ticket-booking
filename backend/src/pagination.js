import { z } from 'zod';

export const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/** Query parameters: "?page=" means the same as leaving it out. */
export const optionalParam = (schema) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const positiveInt = (name, max) => {
  const error = `${name} must be a whole number from 1 to ${max}`;
  return z
    .string({ error })
    .regex(/^\d+$/, error)
    .transform(Number)
    .refine((value) => value >= 1 && value <= max, error);
};

export const paginationParams = {
  page: optionalParam(positiveInt('page', 1_000_000)),
  limit: optionalParam(positiveInt('limit', MAX_LIMIT)),
};
