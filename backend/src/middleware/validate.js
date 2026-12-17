import { HttpError } from '../errors.js';

/** Returns the parsed input, or throws a 400 that lists every problem. */
export function validate(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) {
    const messages = result.error.issues.map((issue) => issue.message);
    throw new HttpError(400, [...new Set(messages)].join('. '));
  }
  return result.data;
}
