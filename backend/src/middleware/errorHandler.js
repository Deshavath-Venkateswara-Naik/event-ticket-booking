// Every error leaves the API as { "error": "message" }.
// Express recognises an error handler by its four parameters.
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }
  const status = err.status ?? 500;
  if (status >= 500) {
    console.error(err);
    return res.status(status).json({ error: 'Something went wrong. Please try again.' });
  }
  res.status(status).json({ error: err.message, ...err.details });
}
