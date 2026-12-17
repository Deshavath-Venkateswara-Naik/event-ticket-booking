import { HttpError } from '../errors.js';

/** Our own errors keep their status. Other people's become 400 or 500. */
function toHttpError(err) {
  if (err instanceof HttpError) return err;
  if (err.type === 'entity.parse.failed') return new HttpError(400, 'Request body is not valid JSON');
  if (err.type === 'entity.too.large') return new HttpError(400, 'Request body is too large');
  // Anything else that Express rejects before our code runs, such as a malformed
  // URL or an unknown encoding.
  if (err.status >= 400 && err.status < 500) return new HttpError(400, err.message);
  console.error(err);
  return new HttpError(500, 'Something went wrong. Please try again.');
}

// Every error leaves the API as { "error": "message" }.
// Express recognises an error handler by its four parameters.
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const { status, message, details } = toHttpError(err);
  res.status(status).json({ error: message, ...details });
}
