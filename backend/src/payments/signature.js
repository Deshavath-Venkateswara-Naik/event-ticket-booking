import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

const hmac = (rawBody) => createHmac('sha256', config.webhookSecret).update(rawBody).digest();

/** HMAC-SHA256 of the raw request body, hex-encoded. */
export function sign(rawBody) {
  return hmac(rawBody).toString('hex');
}

export function isValidSignature(rawBody, signature) {
  if (!/^[0-9a-f]{64}$/i.test(signature ?? '')) return false;
  // Constant time, so response times do not help anyone guess a signature.
  return timingSafeEqual(Buffer.from(signature, 'hex'), hmac(rawBody));
}
