import { EventEmitter } from 'node:events';

/**
 * Announces seat changes inside this process, so that the code changing seats
 * does not need to know who is listening.
 *
 * Emits 'changed' with { eventId, seatIds, state }. Emit only after the
 * transaction has committed, or listeners may hear of a change that never
 * happened.
 */
export const seatUpdates = new EventEmitter();
