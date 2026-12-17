/**
 * An error whose message is safe to send to the client. `details` adds fields
 * next to "error" in the response, for data that the UI needs to act on.
 */
export class HttpError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.details = details;
  }
}
